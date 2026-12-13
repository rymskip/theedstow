import { copy } from "@std/fs";
import { dirname, join } from "@std/path";
import { parse as parseToml } from "@std/toml";
import { z } from "zod";

export const recipesDir = "recipes";

// Each planned build reads its recipe from staged/<recipe>/<version>, so one
// run can build several releases of a recipe.
export const stagedDir = "staged";

// GitHub rejects a job matrix with more than 256 entries.
export const maxMatrixJobs = 256;

// Recipe names reach job names, artifact names and shell arguments.
const recipeName = /^[a-z0-9][a-z0-9._-]*$/;

// Versions reach the same places, and staged paths.
const versionName = /^[0-9][0-9A-Za-z._+-]*$/;

// The GitHub-hosted runner that builds and tests each platform natively.
const runners = new Map([
  ["linux-64", "ubuntu-24.04"],
  ["linux-aarch64", "ubuntu-24.04-arm"],
  ["osx-64", "macos-15-intel"],
  ["osx-arm64", "macos-15"],
  ["win-64", "windows-2025"],
]);

// What a recipe with extra.npm_package installs from, beside its recipe.yaml.
export const npmManifests = ["package.json", "package-lock.json"];

const Workspace = z.object({
  workspace: z.object({ platforms: z.tuple([z.string()], z.string()) }),
});

const RenderedRecipe = z.object({
  package: z.object({ name: z.string(), version: z.string() }),
  source: z.array(z.object({ url: z.string(), sha256: z.string() })),
  about: z.object({ repository: z.string() }),
  extra: z.object({
    latest_version_url: z.string().optional(),
    // Extracts the version from the page at latest_version_url, from the
    // pattern's first capture group, when the page is not the bare version.
    latest_version_pattern: z.string().optional(),
    // Lists every release, as each match of the pattern's first capture group
    // on the page at url, for a project whose releases are not on GitHub.
    versions: z.object({ url: z.string(), pattern: z.string() }).optional(),
    // Prefix of the upstream release tags, when it is not `v`.
    tag_prefix: z.string().optional(),
    // Context variables holding the commit a submodule path of
    // about.repository is pinned to at each release tag.
    submodules: z.record(z.string(), z.string()).optional(),
    // The npm package a recipe installs from the lockfile in its folder, at
    // the recipe's version.
    npm_package: z.string().optional(),
  }).optional(),
});

// A platform the recipe skips renders to no outputs.
const RenderOutput = z.union([
  z.tuple([]),
  z.tuple([z.object({ recipe: RenderedRecipe })]),
]);

export type RenderedRecipe = z.infer<typeof RenderedRecipe>;

export interface Rendered {
  platform: string;
  recipe: RenderedRecipe;
}

export const Build = z.object({
  recipe: z.string().regex(recipeName),
  version: z.string().regex(versionName),
  platform: z.string(),
  runner: z.string(),
});

export type Build = z.infer<typeof Build>;

export async function platforms(): Promise<[string, ...string[]]> {
  const { workspace } = Workspace.parse(
    parseToml(await Deno.readTextFile("pixi.toml")),
  );
  return workspace.platforms;
}

export async function recipeNames(): Promise<string[]> {
  const names = [];
  for await (const entry of Deno.readDir(recipesDir)) {
    if (!entry.isDirectory) {
      continue;
    }
    if (!recipeName.test(entry.name)) {
      throw new Error(
        `${recipesDir}/${entry.name} is not a valid recipe name, expected ${recipeName.source}`,
      );
    }
    names.push(entry.name);
  }
  return names.sort();
}

export function recipePath(recipe: string): string {
  return join(recipesDir, recipe, "recipe.yaml");
}

export function stagedRecipePath(recipe: string, version: string): string {
  if (!versionName.test(version)) {
    throw new Error(
      `${recipe} version ${version} is not a valid version, expected ${versionName.source}`,
    );
  }
  return join(stagedDir, recipe, version, "recipe.yaml");
}

export async function clearStaged(): Promise<void> {
  try {
    await Deno.remove(stagedDir, { recursive: true });
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) {
      throw error;
    }
  }
}

// Copies the recipe's folder, with its variants and test files, to its staged
// path for the version and returns the staged recipe.yaml.
export async function stageRecipe(
  recipe: string,
  version: string,
): Promise<string> {
  const path = stagedRecipePath(recipe, version);
  await copy(join(recipesDir, recipe), dirname(path));
  return path;
}

async function render(
  path: string,
  platform: string,
): Promise<RenderedRecipe | undefined> {
  const { success, stdout } = await new Deno.Command("rattler-build", {
    args: [
      "build",
      "--recipe",
      path,
      "--render-only",
      "--target-platform",
      platform,
    ],
    stdout: "piped",
    stderr: "inherit",
  }).output();
  if (!success) {
    throw new Error(`rendering ${path} for ${platform} failed`);
  }
  const outputs = RenderOutput.parse(
    JSON.parse(new TextDecoder().decode(stdout)),
  );
  return outputs.length === 0 ? undefined : outputs[0].recipe;
}

// Renders the recipe for each platform it builds on, skipping the rest.
export async function renderPlatforms(
  path: string,
  targetPlatforms: string[],
): Promise<[Rendered, ...Rendered[]]> {
  const rendered = [];
  for (const platform of targetPlatforms) {
    const recipe = await render(path, platform);
    if (recipe !== undefined) {
      rendered.push({ platform, recipe });
    }
  }
  const [first, ...rest] = rendered;
  if (first === undefined) {
    throw new Error(`${path} builds for none of ${targetPlatforms.join(", ")}`);
  }
  for (const { platform, recipe } of rest) {
    if (recipe.package.version !== first.recipe.package.version) {
      throw new Error(
        `${path} renders version ${recipe.package.version} for ${platform} but ${first.recipe.package.version} for ${first.platform}`,
      );
    }
  }
  return [first, ...rest];
}

export function builds(recipe: string, rendered: Rendered[]): Build[] {
  return rendered.map(({ platform, recipe: { package: { version } } }) => {
    const runner = runners.get(platform);
    if (runner === undefined) {
      throw new Error(
        `no runner builds ${platform}, add one to scripts/workspace.ts`,
      );
    }
    return Build.parse({ recipe, version, platform, runner });
  });
}

export async function git(...args: string[]): Promise<string> {
  const { success, stdout, stderr } = await new Deno.Command("git", {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!success) {
    throw new Error(
      `git ${args.join(" ")} failed: ${new TextDecoder().decode(stderr)}`,
    );
  }
  return new TextDecoder().decode(stdout);
}

export async function setOutput(name: string, value: unknown): Promise<void> {
  const outputPath = Deno.env.get("GITHUB_OUTPUT");
  if (outputPath) {
    await Deno.writeTextFile(outputPath, `${name}=${JSON.stringify(value)}\n`, {
      append: true,
    });
  }
}
