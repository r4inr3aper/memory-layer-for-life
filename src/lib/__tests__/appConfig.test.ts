/// <reference types="node" />

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import appConfig, { APP_ID } from "../../../app.config";

const BASE = { name: "Zoop", slug: "zoop" };

function build(env: Record<string, string> = {}) {
  const saved = { ...process.env };
  delete process.env.GOOGLE_SERVICES_JSON;
  delete process.env.EAS_BUILD_PROFILE;
  Object.assign(process.env, env);
  try {
    return appConfig({ config: BASE, projectRoot: "." } as never);
  } finally {
    process.env = saved;
  }
}

function firebaseFile(...packages: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "firebase-"));
  const file = join(directory, "google-services.json");
  writeFileSync(
    file,
    JSON.stringify({
      client: packages.map((package_name) => ({
        client_info: { android_client_info: { package_name } },
      })),
    }),
  );
  return { file, directory };
}

describe("the app's identity", () => {
  it.each([
    ["development", `${APP_ID}.dev`],
    ["staging", `${APP_ID}.staging`],
    ["production", APP_ID],
  ])("%s has one id on both platforms", (variant, id) => {
    const config = build({ APP_VARIANT: variant });

    expect(config.android?.package).toBe(id);
    expect(config.ios?.bundleIdentifier).toBe(id);
  });

  it("is not an id another company's app holds on the stores", () => {
    // com.museai.app is a published app that is not ours, and com.zoop.app is too.
    expect(APP_ID).not.toMatch(/muse|zoop/i);
  });
});

describe("the Firebase file", () => {
  it("lets a build through when it covers the package", () => {
    const { file, directory } = firebaseFile(APP_ID, `${APP_ID}.staging`);

    const config = build({ APP_VARIANT: "production", GOOGLE_SERVICES_JSON: file });

    expect(config.android?.googleServicesFile).toBe(file);
    rmSync(directory, { recursive: true });
  });

  it("stops a build it does not cover, and names what to do", () => {
    const { file, directory } = firebaseFile("com.museai.app");

    expect(() =>
      build({ APP_VARIANT: "production", GOOGLE_SERVICES_JSON: file }),
    ).toThrow(/does not cover com\.memorylayer\.app.*com\.museai\.app/s);
    rmSync(directory, { recursive: true });
  });

  it("is not checked where the file is not on this machine", () => {
    expect(() =>
      build({ GOOGLE_SERVICES_JSON: "/only/on/the/build/server.json" }),
    ).not.toThrow();
  });
});
