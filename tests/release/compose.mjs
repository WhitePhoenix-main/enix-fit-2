// From the repository root, use --self-test or pipe the active migration profile's
// "docker compose config --format json" into --stdin. Never run Docker here.
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual as same } from "node:util";

class Violation extends Error {}
const requireRule = (valid, code) => {
  if (!valid) throw new Violation(code);
};
const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const keys = (x, expected) =>
  object(x) && same(Object.keys(x).sort(), [...expected].sort());
const release = "infrastructure/release/";
const limit = 64 * 1024;
const tmp = ":rw,noexec,nosuid,nodev,size=64m,mode=1777";
const postgres = (role) =>
  "Host=candidate-db;Port=5432;Database=enix_candidate;Username=" +
  role +
  "; Passfile=/run/postgres/passfile;GSS Encryption Mode=Disable;SSL Mode=VerifyFull;" +
  " Root Certificate=/run/postgres/ca.pem;Timeout=5;Include Error Detail=false";

// Exact approved model. Unknown fields require review, including entrypoint,
// env_file, network_mode, devices, volumes_from and new build inputs.
const locked = {
  platform: "linux/amd64",
  pull_policy: "never",
  restart: "no",
  init: true,
  read_only: true,
  cap_drop: ["ALL"],
  security_opt: ["no-new-privileges:true"],
  pids_limit: 256,
  tmpfs: ["/tmp" + tmp],
};
const api = { ...locked, user: "app", image: "enix-fit-rc-api:local" };
const volume = (source, target, read_only = true) => ({
  type: "volume",
  source,
  target,
  read_only,
});
const build = (kind, args) => ({
  context: process.cwd(),
  dockerfile: release + "Dockerfile." + kind,
  args,
});
const approved = {
  name: "enix-release",
  networks: {
    frontend: { internal: true, name: "enix-release_frontend" },
    data: { internal: true, name: "enix-release_data" },
  },
  volumes: Object.fromEntries(
    ["api_tls", "api_ca", "api_db", "migration_db", "protection"].map((id) => [
      id,
      { external: true, name: "enix-rc-" + id.replaceAll("_", "-") },
    ]),
  ),
  services: {
    api: {
      ...api,
      build: build("api", { SDK_SHA256: "", ASPNET_SHA256: "" }),
      networks: { frontend: null, data: null },
      environment: {
        Security__BrowserOrigin: "https://candidate.invalid",
        Kestrel__Certificates__Default__Path: "/run/api-tls/api.crt",
        Kestrel__Certificates__Default__KeyPath: "/run/api-tls/api.key",
        ConnectionStrings__Postgres: postgres("enix_app"),
      },
      volumes: [
        volume("api_tls", "/run/api-tls"),
        volume("api_db", "/run/postgres"),
        volume("protection", "/home/app/.aspnet/DataProtection-Keys", false),
      ],
    },
    web: {
      ...locked,
      user: "node",
      image: "enix-fit-rc-web:local",
      build: build("web", { NODE_SHA256: "" }),
      networks: { frontend: null },
      environment: { NODE_EXTRA_CA_CERTS: "/run/api-ca/ca.pem" },
      tmpfs: ["/tmp" + tmp, "/home/node/rc/apps/web/.next/cache" + tmp],
      volumes: [volume("api_ca", "/run/api-ca")],
    },
    migrate: {
      ...api,
      profiles: ["migrate"],
      command: ["--migrate"],
      networks: { data: null },
      environment: { ConnectionStrings__Postgres: postgres("enix_migrator") },
      volumes: [volume("migration_db", "/run/postgres")],
    },
  },
};

function checkBuild(value, expected) {
  requireRule(
    object(value) &&
      typeof value.context === "string" &&
      typeof value.dockerfile === "string" &&
      keys(value.args, Object.keys(expected.args)),
    "build",
  );
  value.context = resolve(value.context);
  value.dockerfile = value.dockerfile.replaceAll("\\", "/");
  for (const [key, digest] of Object.entries(value.args)) {
    requireRule(
      digest === "" ||
        (typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest)),
      "digest",
    );
    value.args[key] = "";
  }
  requireRule(same(value, expected), "build");
}

function checkModel(input) {
  requireRule(object(input), "model");
  const model = structuredClone(input);
  // Compose may retain these YAML anchors as extension fields.
  delete model["x-sandbox"];
  delete model["x-api"];
  requireRule(
    keys(model, Object.keys(approved)) && model.name === approved.name,
    "project",
  );
  // Compose v5 emits defaults even when the file contains no IPAM or command overrides.
  for (const network of Object.values(model.networks ?? {}))
    if (same(network?.ipam, {})) delete network.ipam;
  requireRule(same(model.networks, approved.networks), "network");
  requireRule(same(model.volumes, approved.volumes), "external-volumes");
  requireRule(keys(model.services, Object.keys(approved.services)), "services");

  for (const [id, expected] of Object.entries(approved.services)) {
    const service = model.services[id];
    requireRule(object(service), "service");
    if (service.entrypoint === null) delete service.entrypoint;
    if (service.command === null) delete service.command;
    requireRule(!Object.hasOwn(service, "ports"), "ports");
    requireRule(same(service.profiles, expected.profiles), "profile");
    requireRule(same(service.command, expected.command), "command");
    requireRule(same(service.environment, expected.environment), "environment");
    requireRule(keys(service, Object.keys(expected)), "service-fields");
    if (expected.build) checkBuild(service.build, expected.build);
    requireRule(object(service.networks), "service-network");
    for (const [key, options] of Object.entries(service.networks))
      if (same(options, {})) service.networks[key] = null;
    requireRule(same(service.networks, expected.networks), "service-network");
    requireRule(Array.isArray(service.volumes), "mounts");
    for (const mount of service.volumes) {
      requireRule(object(mount) && mount.type === "volume", "mount-type");
      if (same(mount.volume, {})) delete mount.volume;
      if (!Object.hasOwn(mount, "read_only")) mount.read_only = false;
    }
    requireRule(
      service.volumes.length === expected.volumes.length &&
        expected.volumes.every((wanted) =>
          service.volumes.some((m) => same(m, wanted)),
        ),
      "mounts",
    );
    service.volumes = expected.volumes;
    if (same(service.security_opt, ["no-new-privileges=true"]))
      service.security_opt = ["no-new-privileges:true"];
    requireRule(same(service, expected), "sandbox");
  }
}

function recipes() {
  for (const dir of ["infrastructure", "infrastructure/release"])
    requireRule(lstatSync(dir).isDirectory(), "source");
  const read = (file) => {
    const stat = lstatSync(file);
    requireRule(stat.isFile() && stat.size <= limit, "source");
    return readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  };
  for (const kind of ["api", "web"])
    requireRule(
      !existsSync(release + "Dockerfile." + kind + ".dockerignore"),
      "ignore-override",
    );
  return {
    api: read(release + "Dockerfile.api"),
    web: read(release + "Dockerfile.web"),
    ignore: read(".dockerignore"),
  };
}

function checkRecipes({ api, web, ignore }) {
  const lines = (text) =>
    text
      .split("\n")
      .map((x) => x.trim())
      .filter((x) => x && !x.startsWith("#"));
  const all = [...lines(api), ...lines(web)].join("\n");
  requireRule(
    !/development|--simulate-tier|NODE_TLS_REJECT_UNAUTHORIZED|^ADD\s|^COPY\s+\.\s/im.test(
      all,
    ),
    "recipe-mode",
  );
  for (const [text, pattern] of [
    [api, /\bDOTNET_ENVIRONMENT=Production\b/],
    [api, /\bASPNETCORE_ENVIRONMENT=Production\b/],
    [api, /\bASPNETCORE_URLS=https:\/\/\+:8443\s/],
    [web, /\bNODE_ENV=production\b/],
    [web, /\bENIX_API_ORIGIN=https:\/\/api:8443\s/],
  ])
    requireRule(pattern.test(lines(text).join("\n") + "\n"), "recipe-env");
  const patterns = lines(ignore);
  requireRule(patterns[0] === "**", "ignore");
  const lastInclude = patterns.findLastIndex((x) => x.startsWith("!"));
  requireRule(
    lastInclude > 0 &&
      [
        "**/.*",
        "**/.env*",
        "**/.local",
        "**/*.key",
        "**/*.pem",
        "**/node_modules",
        "**/bin",
        "**/obj",
        "**/offline-app.html",
        "**/shell-assets.js",
      ].every((x) => patterns.indexOf(x) > lastInclude),
    "ignore",
  );
}

// Each fault is injected into an independent clone. Check the precise failing rule.
const faults = [
  [
    "ports",
    (v) => {
      v.services.web.ports = [];
    },
  ],
  [
    "ports",
    (v) => {
      v.services.api.ports = [{ target: 8443, published: "8443" }];
    },
  ],
  [
    "mount-type",
    (v) => {
      v.services.api.volumes[0].type = "bind";
    },
  ],
  [
    "mounts",
    (v) => {
      v.services.web.volumes[0].source = "api_tls";
    },
  ],
  [
    "mounts",
    (v) => {
      v.services.api.volumes[1].source = "migration_db";
    },
  ],
  [
    "mounts",
    (v) => {
      v.services.migrate.volumes[0].read_only = false;
    },
  ],
  [
    "mounts",
    (v) => {
      v.services.migrate.volumes.push(volume("protection", "/tmp/other"));
    },
  ],
  [
    "external-volumes",
    (v) => {
      v.volumes.api_db.driver_opts = { type: "none", o: "bind" };
    },
  ],
  [
    "external-volumes",
    (v) => {
      v.volumes.api_ca.name = v.volumes.api_tls.name;
    },
  ],
  [
    "profile",
    (v) => {
      delete v.services.migrate.profiles;
    },
  ],
  [
    "profile",
    (v) => {
      v.services.migrate.profiles = ["migrate", "default"];
    },
  ],
  [
    "command",
    (v) => {
      v.services.api.command = ["--migrate"];
    },
  ],
  [
    "command",
    (v) => {
      v.services.migrate.command = ["--simulate-tier"];
    },
  ],
  [
    "environment",
    (v) => {
      v.services.api.environment.DOTNET_ENVIRONMENT = "Development";
    },
  ],
  [
    "environment",
    (v) => {
      v.services.web.environment.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    },
  ],
  [
    "environment",
    (v) => {
      v.services.api.environment.ConnectionStrings__Postgres =
        postgres("enix_migrator");
    },
  ],
  [
    "network",
    (v) => {
      v.networks.data.internal = false;
    },
  ],
  [
    "service-network",
    (v) => {
      v.services.web.networks.data = null;
    },
  ],
  [
    "services",
    (v) => {
      v.services.db = {};
    },
  ],
  [
    "service-fields",
    (v) => {
      v.services.api.env_file = [".env"];
    },
  ],
  [
    "service-fields",
    (v) => {
      v.services.web.network_mode = "host";
    },
  ],
  [
    "sandbox",
    (v) => {
      v.services.migrate.user = "root";
    },
  ],
  [
    "sandbox",
    (v) => {
      v.services.api.read_only = false;
    },
  ],
  [
    "digest",
    (v) => {
      v.services.web.build.args.NODE_SHA256 = "latest";
    },
  ],
  [
    "build",
    (v) => {
      v.services.api.build.context = "../other";
    },
  ],
];
const recipeFaults = [
  [
    "recipe-mode",
    (v) => {
      v.api += "\nENV ASPNETCORE_ENVIRONMENT=Development";
    },
  ],
  [
    "recipe-mode",
    (v) => {
      v.web += "\nENV NODE_ENV=development";
    },
  ],
  [
    "recipe-env",
    (v) => {
      v.web = v.web.replaceAll("https://api:8443", "http://api:8443");
    },
  ],
  [
    "ignore",
    (v) => {
      v.ignore += "\n!.local/**";
    },
  ],
];
function regressions(item, validate, cases) {
  validate(item);
  for (const [code, inject] of cases) {
    const copy = structuredClone(item);
    inject(copy);
    try {
      validate(copy);
    } catch (error) {
      if (error instanceof Violation && error.message === code) continue;
    }
    throw new Violation("self-test");
  }
}

async function stdin() {
  const chunks = [];
  let bytes = 0;
  const timer = setTimeout(() => process.stdin.destroy(new Error()), 10_000);
  try {
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > limit) throw new Error();
      chunks.push(chunk);
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } finally {
    clearTimeout(timer);
  }
}

async function main(args) {
  if (args.length !== 1 || !["--self-test", "--stdin"].includes(args[0]))
    return { exitCode: 2, code: "usage" };
  const profile = args[0] === "--stdin";
  if (profile) checkModel(await stdin());
  regressions(approved, checkModel, faults);
  regressions(recipes(), checkRecipes, recipeFaults);
  return {
    exitCode: 0,
    composeChecked: profile,
    rejectedFaults: faults.length + recipeFaults.length,
  };
}
const result = await main(process.argv.slice(2)).catch((error) =>
  error instanceof Violation
    ? { exitCode: 1, code: error.message }
    : { exitCode: 2, code: "input" },
);
process.stdout.write(JSON.stringify(result) + "\n");
process.exitCode = result.exitCode;
