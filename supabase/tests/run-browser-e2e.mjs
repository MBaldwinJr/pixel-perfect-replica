import { syntheticAgneSalesXlsx } from "./agne-sales-fixture.mjs";
// Real browser + real Auth, REST and SMTP, strictly within an ephemeral CI runner.
// This is deliberately a Node script, not a Vitest/JSDOM test.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import {
  syntheticAgnePdf,
  syntheticAgneSupplierPdf,
  syntheticAgneStockPdf,
  syntheticAgneMovementPdf,
  syntheticAgnePositionPdf,
} from "./agne-fixture.mjs";

assert.equal(process.env.CI, "true");
assert.equal(process.env.PGHOST, "127.0.0.1");
assert.equal(process.env.PGDATABASE, "peixoto_auth_test");
assert.ok(process.env.PGPASSWORD && process.env.AUTH_TEST_JWT_SECRET?.length >= 32);
assert.ok(process.env.PLAYWRIGHT_PREFIX);
const require = createRequire(join(process.env.PLAYWRIGHT_PREFIX, "package.json"));
const { chromium } = require("playwright");
const app = "http://127.0.0.1:4173";
const api = "http://127.0.0.1:54321";
const auth = "http://127.0.0.1:9999";
const mail = "http://127.0.0.1:8025";
const resultsDir = resolve("e2e-screenshots");
const secret = process.env.AUTH_TEST_JWT_SECRET;
const password = "Only-Fictional-Runner-2026!";
const newPassword = "Only-Fictional-Recovery-2026!";
const invitedPassword = "Only-Fictional-Invite-2026!";
const db = postgres({
  host: "127.0.0.1",
  port: Number(process.env.PGPORT ?? 5432),
  database: "peixoto_auth_test",
  user: "postgres",
  password: process.env.PGPASSWORD,
  ssl: false,
  max: 1,
});

function jwt(role) {
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const input =
    encode({ alg: "HS256", typ: "JWT" }) +
    "." +
    encode({ role, iss: "supabase", exp: Math.floor(Date.now() / 1000) + 3600 });
  return input + "." + createHmac("sha256", secret).update(input).digest("base64url");
}
const anonKey = jwt("anon");
const serviceKey = jwt("service_role");
function pass(label) {
  console.log("PASS browser E2E: " + label);
}
function ok(result, label) {
  assert.equal(result.error, null, label + ": unexpected error " + (result.error?.code ?? ""));
  return result.data;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function poll(description, condition, timeout = 30_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await condition();
    if (result) return result;
    await sleep(200);
  }
  throw new Error("Timed out: " + description);
}

// Fixed-target API proxy. No mocked responses and no remote network targets.
const proxy = createServer((req, res) => {
  const url = new URL(req.url, api);
  if (url.origin !== api) {
    res.writeHead(403).end();
    return;
  }
  const prefix = url.pathname.startsWith("/auth/v1/")
    ? "/auth/v1"
    : url.pathname.startsWith("/rest/v1/")
      ? "/rest/v1"
      : null;
  if (!prefix) {
    res.writeHead(404).end();
    return;
  }
  const port = prefix === "/auth/v1" ? 9999 : 3000;
  const upstream = request(
    {
      hostname: "127.0.0.1",
      port,
      path: url.pathname.slice(prefix.length) + url.search,
      method: req.method,
      headers: { ...req.headers, host: "127.0.0.1:" + port },
    },
    (incoming) => {
      res.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
});

const service = createClient(api, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const newEmail = (label) => label + "-" + randomUUID() + "@example.test";
async function createFixture(email, name) {
  return ok(
    await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name },
    }),
    "fixture account",
  ).user.id;
}
function cnpj(base) {
  function digit(s) {
    const weights =
      s.length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const rest = [...s].reduce((sum, n, i) => sum + Number(n) * weights[i], 0) % 11;
    return rest < 2 ? "0" : String(11 - rest);
  }
  const first = base + digit(base);
  return first + digit(first);
}
function buildApplication(env) {
  return new Promise((resolve, reject) => {
    const child = spawn("npm", ["run", "build"], {
      env,
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error("Build failed: " + code)),
    );
  });
}
async function assertPublicBundleSafe(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = join(path, entry.name);
    if (entry.isDirectory()) await assertPublicBundleSafe(file);
    else if (/\.(js|mjs|html|json|map|css)$/.test(entry.name)) {
      const content = await readFile(file, "utf8");
      assert.ok(
        !content.includes(serviceKey),
        "A service credential was embedded in a public asset.",
      );
      // The production backend ref is intentionally not emitted in runner assets.
      assert.ok(!content.includes("armlspoysofawgxdwjqc.supabase.co"), "Hosted API in test build.");
    }
  }
}

let browser;
let server;
let serverExitCode;
const browserErrors = [];
async function context(viewport = { width: 1440, height: 900 }) {
  const c = await browser.newContext({ viewport, serviceWorkers: "block" });
  await c.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if ([app, api, auth].includes(url.origin)) return route.continue();
    return route.abort();
  });
  const page = await c.newPage();
  page.on("pageerror", () => browserErrors.push("Uncaught browser error"));
  page.setDefaultTimeout(30_000);
  return { c, page };
}
const visible = (locator) => locator.waitFor({ state: "visible" });
const hidden = (locator) => locator.waitFor({ state: "hidden" });
const heading = (p, name) => p.getByRole("heading", { name, exact: true });
const button = (p, name) => p.getByRole("button", { name, exact: true });
const tab = (p, name) => p.getByRole("tab", { name, exact: true });
const row = (p, email) => p.getByRole("row").filter({ hasText: email });
async function login(page, email, pwd = password) {
  await page.goto(app + "/auth");
  await page.getByLabel("E-mail", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(pwd);
  await button(page, "Entrar").click();
  await page.waitForURL("**/dashboard");
}
async function settings(page, selectedTab = "Empresa") {
  await page.getByRole("link", { name: "Configurações", exact: true }).click();
  await visible(heading(page, "Configurações"));
  await tab(page, selectedTab).click();
}
async function setActive(page, email, active) {
  const user = row(page, email);
  await button(user, active ? "Reativar" : "Desativar").click();
  await button(page.getByRole("alertdialog"), "Confirmar").click();
  await visible(user.getByText(active ? "Ativo" : "Inativo", { exact: true }));
}
async function newUserForm(page, email) {
  await button(page, "Novo usuário").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nome completo").fill("Colaborador fictício");
  await dialog.getByLabel("E-mail", { exact: true }).fill(email);
  await dialog.getByLabel("Senha provisória").fill(password);
  await dialog.locator("#nu-compras").click();
  await button(dialog, "Criar usuário").click();
  return dialog;
}
async function mailLink(recipient, type) {
  return poll("local SMTP receipt (" + type + ")", async () => {
    const list = await fetch(mail + "/api/v1/messages");
    if (!list.ok) return false;
    const data = await list.json();
    const match = data.messages?.find((item) =>
      item.To?.some((addr) => addr.Address === recipient),
    );
    if (!match) return false;
    const res = await fetch(mail + "/api/v1/message/" + encodeURIComponent(match.ID));
    if (!res.ok) return false;
    const message = await res.json();
    // Extract only the expected local confirmation URL; never log email contents.
    const hrefs = [...(message.HTML ?? "").matchAll(/href=["']([^"']+)["']/g)].map((m) =>
      m[1].replaceAll("&amp;", "&"),
    );
    const link = hrefs
      .map((s) => {
        try {
          return new URL(s);
        } catch {
          return null;
        }
      })
      .find(
        (u) =>
          u &&
          [auth, api].includes(u.origin) &&
          ["/verify", "/auth/v1/verify"].includes(u.pathname) &&
          u.searchParams.get("type") === type &&
          u.searchParams.get("redirect_to") === app + "/reset-password",
      );
    return link?.href ?? false;
  });
}
async function assertNoOverflow(page) {
  const size = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  assert.ok(size.scroll <= size.width + 1, "Unexpected horizontal page overflow.");
}

try {
  await mkdir(resultsDir, { recursive: true });
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(54321, "127.0.0.1", resolve);
  });
  const env = {
    ...process.env,
    NITRO_PRESET: "node-server",
    VITE_SUPABASE_URL: api,
    VITE_SUPABASE_PUBLISHABLE_KEY: anonKey,
    VITE_SUPABASE_PROJECT_ID: "ci-local-only",
    SUPABASE_URL: api,
    SUPABASE_PUBLISHABLE_KEY: anonKey,
  };
  // No service signing credential is passed to the frontend build.
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.AUTH_TEST_JWT_SECRET;
  await buildApplication(env);
  await assertPublicBundleSafe(resolve(".output/public"));
  server = spawn(process.execPath, [".output/server/index.mjs"], {
    env: { ...env, HOST: "127.0.0.1", PORT: "4173", SUPABASE_SERVICE_ROLE_KEY: serviceKey },
    stdio: ["ignore", "ignore", "inherit"],
  });
  server.on("exit", (code) => {
    serverExitCode = code;
  });
  await poll(
    "local compiled application",
    async () => {
      if (serverExitCode !== undefined) throw new Error("App server exited: " + serverExitCode);
      try {
        return (await fetch(app + "/auth")).ok;
      } catch {
        return false;
      }
    },
    60_000,
  );
  pass("compiled app starts locally and public bundle has no service key or hosted backend URL");

  const companyA = randomUUID();
  const companyB = randomUUID();
  const adminMail = newEmail("browser-admin");
  const otherAdminMail = newEmail("browser-other");
  const memberMail = newEmail("browser-member");
  const inviteMail = newEmail("browser-invite");
  const adminId = await createFixture(adminMail, "Administrador fictício");
  const otherId = await createFixture(otherAdminMail, "Segundo administrador fictício");
  await db`insert into public.companies(id,legal_name,cnpj,tax_regime,state)
    values (${companyA},'Empresa E2E Alfa',${cnpj("987654320001")},'lucro_real','RS'),
           (${companyB},'Empresa E2E Beta',${cnpj("876543210001")},'lucro_real','RS')`;
  await db`insert into public.user_roles(company_id,user_id,role)
    values (${companyA},${adminId},'admin'),(${companyB},${adminId},'compras'),(${companyB},${otherId},'admin')`;

  browser = await chromium.launch({ headless: true });
  const admin = await context();
  await admin.page.goto(app + "/dashboard");
  await admin.page.waitForURL("**/auth");
  await visible(heading(admin.page, "Acesso à plataforma"));
  await tab(admin.page, "Criar conta").click();
  await visible(admin.page.getByText(/O cadastro público está desativado/));
  await tab(admin.page, "Entrar").click();
  pass("unauthenticated route protected and public registration disabled");

  await login(admin.page, adminMail);
  await visible(heading(admin.page, "Escolha a empresa para continuar"));
  await admin.page.getByLabel("Empresa ativa").selectOption(companyA);
  await visible(heading(admin.page, "Dashboard Executivo"));
  await assertNoOverflow(admin.page);
  await admin.page.screenshot({ path: join(resultsDir, "desktop-dashboard.png") });
  pass("login, deliberate tenant selection and desktop dashboard layout");

  // Real authenticated P1 workflow, synthetic XML only.
  await admin.page.getByRole("link", { name: "Fornecedores", exact: true }).click();
  await button(admin.page, "Novo fornecedor").click();
  let fiscalDialog = admin.page.getByRole("dialog");
  await fiscalDialog.getByLabel("CNPJ", { exact: true }).fill(cnpj("112223330001"));
  await fiscalDialog
    .getByLabel("Razão social", { exact: true })
    .fill("Fornecedor fiscal sintético");
  await button(fiscalDialog, "Salvar fornecedor").click();
  await hidden(fiscalDialog);
  await visible(admin.page.getByText("Fornecedor fiscal sintético", { exact: true }));
  await tab(admin.page, "Fornecedores AGNE").click();
  const supplierPdf = {
    name: "synthetic-suppliers.pdf",
    mimeType: "application/pdf",
    buffer: syntheticAgneSupplierPdf(),
  };
  await admin.page.getByLabel("PDF de fornecedores").setInputFiles(supplierPdf);
  await visible(admin.page.getByText("Empresa no relatório: Empresa sintética", { exact: true }));
  const confirmSuppliers = button(admin.page, "Confirmar importação de fornecedores");
  assert.ok(await confirmSuppliers.isDisabled());
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmSuppliers.click();
  await visible(admin.page.getByText("3 fornecedores registrados.", { exact: true }));
  await visible(admin.page.getByText("Fornecedor AGNE sintético", { exact: true }));
  await visible(admin.page.getByText("CPF protegido", { exact: true }));
  assert.equal(await admin.page.getByText("123.456.789-00", { exact: false }).count(), 0);
  await admin.page.getByLabel("PDF de fornecedores").setInputFiles(supplierPdf);
  await visible(admin.page.getByText("Empresa no relatório: Empresa sintética", { exact: true }));
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmSuppliers.click();
  await visible(
    admin.page.getByText("Relatório de fornecedores já registrado (idêntico).", { exact: true }),
  );
  pass(
    "supplier AGNE actual PDF preview, CPF redaction, duplicate CNPJ preservation and idempotent retry",
  );

  await admin.page.getByRole("link", { name: "Produtos", exact: true }).click();
  await button(admin.page, "Novo produto").click();
  fiscalDialog = admin.page.getByRole("dialog");
  await fiscalDialog.getByLabel("Código interno (SKU)", { exact: true }).fill("P1-SKU");
  await fiscalDialog.getByLabel("Descrição", { exact: true }).fill("Produto fiscal sintético");
  await fiscalDialog.getByLabel("NCM (8 dígitos)", { exact: true }).fill("25232910");
  await button(fiscalDialog, "Salvar produto").click();
  await hidden(fiscalDialog);
  await visible(admin.page.getByText("Produto fiscal sintético", { exact: true }));
  pass("P1 supplier and product catalogs persist through real UI and RLS");

  // Real PDF.js worker, preview, explicit tenant confirmation, and atomic RPC.
  await tab(admin.page, "Catálogo AGNE").click();
  const syntheticReport = {
    name: "synthetic-agne.pdf",
    mimeType: "application/pdf",
    buffer: syntheticAgnePdf(),
  };
  await admin.page.getByLabel("Arquivo PDF").setInputFiles(syntheticReport);
  await visible(admin.page.getByText("Empresa no relatório: Empresa sintética", { exact: true }));
  const confirmAgne = button(admin.page, "Confirmar importação AGNE");
  assert.ok(await confirmAgne.isDisabled());
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmAgne.click();
  await visible(admin.page.getByText("1 produtos registrados.", { exact: true }));
  await visible(admin.page.getByText("Produto AGNE sintético", { exact: true }));
  await admin.page.getByLabel("Arquivo PDF").setInputFiles(syntheticReport);
  await visible(admin.page.getByText("Empresa no relatório: Empresa sintética", { exact: true }));
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmAgne.click();
  await visible(admin.page.getByText("Relatório já registrado (idêntico).", { exact: true }));
  pass("AGNE PDF worker preview, signed cost snapshot, explicit confirmation and idempotent retry");
  await tab(admin.page, "Estoque AGNE").click();
  const stockPdf = {
    name: "synthetic-stock.pdf",
    mimeType: "application/pdf",
    buffer: syntheticAgneStockPdf(),
  };
  await admin.page.getByLabel("PDF de estoque").setInputFiles(stockPdf);
  await visible(admin.page.getByText("1 produtos", { exact: false }).first());
  const confirmStock = button(admin.page, "Confirmar importação de estoque");
  assert.equal(await confirmStock.isDisabled(), true);
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmStock.click();
  await visible(admin.page.getByText("1 produtos de estoque registrados.", { exact: true }));
  await visible(admin.page.getByText("Produto estoque sintético", { exact: true }));
  await visible(
    admin.page.getByText("1 de 1 códigos encontrados · 0 sem correspondência.", { exact: true }),
  );
  await admin.page.getByLabel("Filtro de saldo").selectOption("negative");
  await visible(admin.page.getByText("Produto estoque sintético", { exact: true }));
  await admin.page.getByLabel("PDF de estoque").setInputFiles(stockPdf);
  await visible(confirmStock);
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmStock.click();
  await visible(
    admin.page.getByText("Relatório de estoque já registrado (idêntico).", { exact: true }),
  );
  pass("AGNE stock PDF actual browser path, signed balance, catalog coverage and idempotent retry");
  await tab(admin.page, "Vendas AGNE").click();
  const salesFile = {
    name: "synthetic-sales.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: syntheticAgneSalesXlsx(),
  };
  await admin.page.getByLabel("XLSX de vendas").setInputFiles(salesFile);
  const confirmSales = button(admin.page, "Confirmar importação de vendas");
  await visible(confirmSales);
  assert.ok(await confirmSales.isDisabled());
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmSales.click();
  await visible(admin.page.getByText("1 produtos de vendas registrados.", { exact: true }));
  await visible(admin.page.getByText("Produto vendas sintético", { exact: true }));
  await visible(
    admin.page.getByText("1 códigos encontrados no catálogo · 0 ausentes.", { exact: true }),
  );
  await visible(
    admin.page.getByText(
      "1 códigos de vendas encontrados no estoque · 0 ausentes · 1 com venda positiva e saldo não positivo.",
      { exact: true },
    ),
  );
  await admin.page.getByLabel("Filtro de vendas").selectOption("A");
  await visible(admin.page.getByText("Produto vendas sintético", { exact: true }));
  await admin.page.getByLabel("XLSX de vendas").setInputFiles(salesFile);
  await visible(confirmSales);
  await admin.page.getByRole("checkbox", { name: /Confirmo que este relatório pertence/ }).check();
  await confirmSales.click();
  await visible(
    admin.page.getByText("Relatório de vendas já registrado (idêntico).", { exact: true }),
  );
  pass(
    "AGNE sales compressed XLSX upload, period totals, ABC, inventory and catalog links, duplicate protection",
  );

  await tab(admin.page, "Movimentação AGNE").click();
  const movementPdf = {
    name: "synthetic-movement.pdf",
    mimeType: "application/pdf",
    buffer: syntheticAgneMovementPdf(),
  };
  await admin.page.getByLabel("PDF Relação Movimento por Produto").setInputFiles(movementPdf);
  const confirmMovement = button(admin.page, "Confirmar importação da movimentação");
  await visible(confirmMovement);
  assert.ok(await confirmMovement.isDisabled());
  await admin.page
    .getByRole("checkbox", { name: /Confirmo que este relatório é da empresa/ })
    .check();
  await confirmMovement.click();
  await visible(admin.page.getByText("1 produtos registrados.", { exact: true }));
  await visible(admin.page.getByText("Produto movimento sintético", { exact: true }));
  await admin.page.getByLabel("PDF Relação Movimento por Produto").setInputFiles(movementPdf);
  await visible(confirmMovement);
  await admin.page
    .getByRole("checkbox", { name: /Confirmo que este relatório é da empresa/ })
    .check();
  await confirmMovement.click();
  await visible(admin.page.getByText("Relatório já registrado.", { exact: true }));
  pass("AGNE movement actual browser PDF summary, explicit confirmation and idempotency");

  await tab(admin.page, "Posição histórica").click();
  const positionPdf = {
    name: "synthetic-position.pdf",
    mimeType: "application/pdf",
    buffer: syntheticAgnePositionPdf(cnpj("987654320001")),
  };
  await admin.page.getByLabel("PDF de posição de estoque").setInputFiles(positionPdf);
  const confirmPosition = button(admin.page, "Confirmar importação da posição");
  await visible(confirmPosition);
  assert.ok(await confirmPosition.isDisabled());
  await admin.page.getByRole("checkbox", { name: /Confirmo registrar como evidência/ }).check();
  await confirmPosition.click();
  await visible(admin.page.getByText("1 produtos da posição registrados.", { exact: true }));
  await visible(admin.page.getByText("Produto posição sintético", { exact: false }));
  await admin.page.getByLabel("Movimentação compatível").selectOption({ index: 1 });
  await admin.page.getByRole("checkbox", { name: /Confirmo que o escopo e as unidades/ }).check();
  await visible(admin.page.getByText("1 produtos", { exact: true }));
  await admin.page.getByLabel("PDF de posição de estoque").setInputFiles(positionPdf);
  await visible(confirmPosition);
  await admin.page.getByRole("checkbox", { name: /Confirmo registrar como evidência/ }).check();
  await confirmPosition.click();
  await visible(admin.page.getByText("Posição já registrada.", { exact: true }));
  pass("Historical AGNE PDF preview, opening boundary comparison and idempotency");

  const now = new Date();
  const period = now.toISOString().slice(0, 7);
  const keyPrefix =
    "43" +
    period.slice(2, 4) +
    period.slice(5, 7) +
    cnpj("112223330001") +
    "55001000000001112345678";
  const remainder =
    [...keyPrefix]
      .reverse()
      .reduce((sum, d, i) => sum + (d.charCodeAt(0) - 48) * (2 + (i % 8)), 0) % 11;
  const accessKey = keyPrefix + (remainder < 2 ? 0 : 11 - remainder);
  const xml =
    '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe' +
    accessKey +
    '" versao="4.00">' +
    "<ide><cUF>43</cUF><cNF>12345678</cNF><mod>55</mod><serie>1</serie><nNF>1</nNF><dhEmi>" +
    period +
    "-01T10:00:00-03:00</dhEmi><tpNF>1</tpNF><tpEmis>1</tpEmis><cDV>" +
    accessKey.at(-1) +
    "</cDV><tpAmb>1</tpAmb></ide>" +
    "<emit><CNPJ>" +
    cnpj("112223330001") +
    "</CNPJ><xNome>Fornecedor fiscal sintético</xNome><CRT>1</CRT></emit><dest><CNPJ>" +
    cnpj("987654320001") +
    "</CNPJ></dest>" +
    '<det nItem="1"><prod><cProd>F-1</cProd><xProd>Item XML sintético</xProd><NCM>25232910</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>10.1500000000</vUnCom><vProd>20.30</vProd></prod><imposto><ICMS><ICMSSN101><orig>0</orig><CSOSN>101</CSOSN><pCredSN>2.5000</pCredSN><vCredICMSSN>1.25</vCredICMSSN></ICMSSN101></ICMS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>20.30</vBC><vIBS>0.02</vIBS><gCBS><vCBS>0.18</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>' +
    "<total><ICMSTot><vProd>20.30</vProd><vNF>20.30</vNF><vICMS>0.10</vICMS><vPIS>0.00</vPIS></ICMSTot><IBSCBSTot><gIBS><vIBS>0.02</vIBS></gIBS><gCBS><vCBS>0.18</vCBS></gCBS></IBSCBSTot></total></infNFe></NFe><protNFe><infProt><tpAmb>1</tpAmb><chNFe>" +
    accessKey +
    "</chNFe><nProt>123456789012345</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>";
  await admin.page.getByRole("link", { name: "Documentos Fiscais", exact: true }).click();
  await admin.page.getByLabel("Competência de emissão").fill(period);
  await button(admin.page, "Importar XML").click();
  fiscalDialog = admin.page.getByRole("dialog");
  await fiscalDialog.getByLabel("Arquivos XML").setInputFiles([
    { name: "fixture.xml", mimeType: "text/xml", buffer: Buffer.from(xml) },
    { name: "same.xml", mimeType: "text/xml", buffer: Buffer.from(xml) },
    {
      name: "wrong-tenant.xml",
      mimeType: "text/xml",
      buffer: Buffer.from(
        xml.replace("<dest><CNPJ>" + cnpj("987654320001"), "<dest><CNPJ>" + cnpj("876543210001")),
      ),
    },
  ]);
  await button(fiscalDialog, "Importar arquivos").click();
  await visible(fiscalDialog.getByText("Importada", { exact: true }));
  await visible(fiscalDialog.getByText("Já importada (idêntica)", { exact: true }));
  await visible(fiscalDialog.getByText(/destinatário não pertence à empresa/));
  await button(fiscalDialog, "Fechar").click();
  await hidden(fiscalDialog);
  await button(admin.page, "Ver NF-e 1").click();
  await visible(
    admin.page
      .getByRole("dialog")
      .getByText(
        "2 cadastros com o mesmo CNPJ do emitente. Correspondência ambígua, revise antes de vincular.",
        { exact: true },
      ),
  );
  const itemCell = admin.page.getByRole("dialog").getByRole("cell", { name: /Item XML sintético/ });
  await visible(itemCell.getByText("Item XML sintético", { exact: true }));
  await visible(itemCell.getByText("F-1", { exact: true }));
  const snCell = admin.page.getByRole("dialog").getByRole("cell", { name: /R\$ 1,25/ });
  await visible(snCell.getByText("R$ 1,25", { exact: true }));
  await visible(snCell.getByText("2,5%", { exact: true }));
  await admin.page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await admin.page.getByRole("link", { name: "Inteligência Tributária", exact: true }).click();
  await admin.page.getByLabel("Competência de emissão").fill(period);
  await visible(admin.page.getByText("R$ 20,30", { exact: true }));
  await visible(admin.page.getByText("R$ 0,10", { exact: true }));
  await visible(admin.page.getByText("R$ 1,25", { exact: true }));
  await visible(admin.page.getByText("R$ 0,00", { exact: true }));
  const [fiscalRows] =
    await db`select count(*)::integer as n from public.fiscal_documents where company_id=${companyA}`;
  assert.equal(fiscalRows.n, 1);
  await admin.page.screenshot({ path: join(resultsDir, "fiscal-evidence.png") });
  pass(
    "P1 real XML import, duplicate and mismatched tenant rejection, item detail and exact declared tax evidence",
  );

  // The issued synthetic document has the selected tenant as emitter and a CPF recipient.
  const issuedPrefix = keyPrefix
    .replace(cnpj("112223330001"), cnpj("987654320001"))
    .replace("55001000000001", "55001000000002");
  const issuedRemainder =
    [...issuedPrefix]
      .reverse()
      .reduce((sum, d, i) => sum + (d.charCodeAt(0) - 48) * (2 + (i % 8)), 0) % 11;
  const issuedKey = issuedPrefix + (issuedRemainder < 2 ? 0 : 11 - issuedRemainder);
  const issuedXml = xml
    .replaceAll(accessKey, issuedKey)
    .replace("<nNF>1</nNF>", "<nNF>2</nNF>")
    .replace("<cProd>F-1</cProd>", "<cProd>00123</cProd>")
    .replace("<cDV>" + accessKey.at(-1), "<cDV>" + issuedKey.at(-1))
    .replace("<emit><CNPJ>" + cnpj("112223330001"), "<emit><CNPJ>" + cnpj("987654320001"))
    .replace("<dest><CNPJ>" + cnpj("987654320001") + "</CNPJ>", "<dest><CPF>52998224725</CPF>")
    .replace("<vNF>20.30</vNF>", "<vNF>31.25</vNF>")
    .replace("<vCredICMSSN>1.25</vCredICMSSN>", "<vCredICMSSN>0.00</vCredICMSSN>");
  await admin.page.getByRole("link", { name: "Documentos Fiscais", exact: true }).click();
  await admin.page.getByLabel("Tipo de NF-e").selectOption("issued");
  await admin.page.getByLabel("Competência de emissão").fill(period);
  await button(admin.page, "Importar XML").click();
  fiscalDialog = admin.page.getByRole("dialog");
  await fiscalDialog.getByLabel("Arquivos XML").setInputFiles([
    { name: "issued.xml", mimeType: "text/xml", buffer: Buffer.from(issuedXml) },
    { name: "received-as-issued.xml", mimeType: "text/xml", buffer: Buffer.from(xml) },
  ]);
  await button(fiscalDialog, "Importar arquivos").click();
  await visible(fiscalDialog.getByText("Importada", { exact: true }));
  await visible(fiscalDialog.getByText(/emitente não pertence à empresa/));
  await button(fiscalDialog, "Fechar").click();
  await hidden(fiscalDialog);
  await button(admin.page, "Ver NF-e 2").click();
  await visible(admin.page.getByRole("dialog").getByText(/Pessoa física \(CPF protegido\)/));
  await visible(
    admin.page
      .getByRole("dialog")
      .getByText("1 de 1 itens localizados pelo código interno; 1 com diferença de NCM ou CEST.", {
        exact: true,
      }),
  );
  assert.equal(
    await admin.page.getByRole("dialog").getByText("52998224725", { exact: false }).count(),
    0,
  );
  await admin.page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await admin.page.getByRole("link", { name: "Inteligência Tributária", exact: true }).click();
  await admin.page.getByLabel("Tipo de NF-e").selectOption("issued");
  await admin.page.getByLabel("Competência de emissão").fill(period);
  await visible(admin.page.getByText("R$ 31,25", { exact: true }));
  await admin.page.getByLabel("Tipo de NF-e").selectOption("received");
  await visible(admin.page.getByText("R$ 20,30", { exact: true }));
  pass(
    "issued NF-e validates emitter, protects CPF and separates tax evidence from received documents",
  );

  await admin.page.getByRole("link", { name: "Produtos", exact: true }).click();
  await tab(admin.page, "Posição histórica").click();
  await button(admin.page, "Consultar XMLs").click();
  await admin.page.getByLabel("CNPJ do fornecedor", { exact: true }).fill(cnpj("112223330001"));
  await admin.page.getByLabel("Código no XML (cProd)").fill("F-1");
  await admin.page.getByLabel("CFOP do item no XML").fill("5102");
  await admin.page.getByLabel("Início", { exact: true }).fill(period + "-01");
  await admin.page.getByLabel("Fim", { exact: true }).fill(period + "-01");
  await admin.page.getByRole("checkbox", { name: /Confirmo que este código e unidade/ }).check();
  await admin.page.getByRole("button", { name: "Consultar XMLs", exact: true }).first().click();
  await visible(admin.page.getByText("R$ 10,15", { exact: true }));
  await visible(admin.page.getByText("R$ 20,30", { exact: true }));
  pass(
    "Position XML evidence uses explicit supplier code, CFOP and unit without automatic mapping",
  );

  await admin.page
    .getByLabel("Linha de evidência (uma por NCM observado)")
    .selectOption({ index: 1 });
  await admin.page
    .getByLabel("Justificativa da equivalência")
    .fill("Identidade e embalagem sintéticas conferidas");
  await admin.page.getByRole("checkbox", { name: /Confirmo a identidade e embalagem/ }).check();
  await button(admin.page, "Registrar vínculo").click();
  await visible(admin.page.getByText("Vínculo revisado registrado.", { exact: true }));
  await visible(admin.page.getByText("Revisado", { exact: true }));
  await admin.page.getByLabel("Início do histórico").fill(period + "-01");
  await admin.page.getByLabel("Fim do histórico").fill(period + "-01");
  await button(admin.page, "Comparar histórico").click();
  await visible(admin.page.getByText("R$ 10,1500", { exact: true }));
  await visible(admin.page.getByText("vigência integral", { exact: false }));
  await button(admin.page, "Revogar vínculo").click();
  await admin.page.getByLabel("Motivo da revogação").fill("Revisão sintética do fornecedor");
  await button(admin.page, "Confirmar revogação").click();
  await visible(admin.page.getByText("Vínculo revogado. Histórico preservado.", { exact: true }));
  await visible(admin.page.getByText("Revogado", { exact: true }));
  await visible(admin.page.getByText("Nenhum vínculo vigente para o intervalo.", { exact: true }));
  pass("Reviewed supplier link from XML line, weighted SKU history and audited revocation");

  await admin.page.getByRole("link", { name: "Inteligência Tributária", exact: true }).click();
  await tab(admin.page, "Fornecedores e IBS/CBS").click();
  await admin.page.getByLabel("Competência do fornecedor").fill(period);
  await visible(admin.page.getByText("Fornecedor fiscal sintético", { exact: true }));
  await visible(admin.page.getByText("R$ 0,02", { exact: true }));
  await visible(admin.page.getByText("R$ 0,18", { exact: true }));
  await admin.page.getByLabel("CNPJ para filtrar").fill(cnpj("876543210001"));
  await button(admin.page, "Filtrar fornecedores").click();
  await visible(admin.page.getByText(/Nenhum fornecedor com NF-e elegível/));
  pass("RTC supplier documentary coverage and exact CNPJ filter");

  await admin.page.getByRole("link", { name: "Simulador de Compras", exact: true }).click();
  await admin.page.getByLabel("Data prevista da operação").fill("2027-03-01");
  await admin.page.getByLabel("Produto / SKU AGNE").fill("SYN");
  await admin.page.getByLabel("Lote e unidade (iguais)").fill("100 UN");
  await admin.page
    .getByLabel("Fornecedor 1 (nome / CNPJ)", { exact: true })
    .fill("Cotação regular");
  await admin.page
    .getByLabel("Fornecedor 2 (nome / CNPJ)", { exact: true })
    .fill("Cotação Simples");
  for (const [idx, regime, total, ibs, cbs] of [
    [0, "regular", "1100", "10", "100"],
    [1, "simples_das", "1030", "2", "18"],
  ]) {
    await admin.page
      .getByLabel("Regime IBS/CBS informado pelo fornecedor")
      .nth(idx)
      .selectOption(regime);
    await admin.page
      .getByLabel("Total a pagar ao fornecedor (R$)", { exact: true })
      .nth(idx)
      .fill(total);
    await admin.page
      .getByLabel("IBS estimado para crédito (R$)", { exact: true })
      .nth(idx)
      .fill(ibs);
    await admin.page
      .getByLabel("CBS estimada para crédito (R$)", { exact: true })
      .nth(idx)
      .fill(cbs);
    await admin.page
      .getByLabel("Outros créditos estimados (R$)", { exact: true })
      .nth(idx)
      .fill("0");
    await admin.page
      .getByRole("checkbox", { name: /Confirmo que os valores são estimativas/ })
      .nth(idx)
      .check();
  }
  await admin.page.getByRole("checkbox", { name: /Considerar cenário com adquirente/ }).check();
  await admin.page.getByRole("checkbox", { name: /Confirmo que todas as cotações/ }).check();
  await visible(admin.page.getByText("Menor desembolso: Cotação Simples", { exact: true }));
  await visible(
    admin.page.getByText("Menor custo líquido no cenário: Cotação regular", { exact: true }),
  );
  await admin.page.getByLabel("Data prevista da operação").fill("2027-02-28");
  for (let i = 0; i < 2; i++)
    await admin.page
      .getByRole("checkbox", { name: /Confirmo que os valores são estimativas/ })
      .nth(i)
      .check();
  await visible(
    admin.page.getByText("Menor custo líquido no cenário: Cotação Simples", { exact: true }),
  );
  pass("RTC purchase simulations exact cash versus conditional net and transition block");

  await settings(admin.page);
  await visible(heading(admin.page, "Cadastro da empresa"));
  await admin.page.getByLabel("Cidade", { exact: true }).fill("Cidade de homologação");
  await button(admin.page, "Salvar alterações").click();
  await visible(admin.page.getByText("Dados da empresa salvos.", { exact: true }));
  await button(admin.page, "Confirmar dados").click();
  await visible(admin.page.getByText(/Confirmado em/));
  const [confirmed] =
    await db`select city,data_confirmed_by from public.companies where id=${companyA}`;
  assert.equal(confirmed.city, "Cidade de homologação");
  assert.equal(confirmed.data_confirmed_by, adminId);
  await admin.page.getByLabel("Cidade", { exact: true }).fill("Cidade revisada");
  await button(admin.page, "Salvar alterações").click();
  await visible(admin.page.getByText("Pendente de confirmação", { exact: true }));
  const [revised] = await db`select data_confirmed_at from public.companies where id=${companyA}`;
  assert.equal(revised.data_confirmed_at, null);
  pass("company validation, confirmation with authenticated actor and invalidation after edit");

  await tab(admin.page, "Usuários e perfis").click();
  await hidden(await newUserForm(admin.page, memberMail));
  const memberRow = row(admin.page, memberMail);
  await visible(memberRow.getByText("Compras", { exact: true }));
  await visible(memberRow.getByText("Ativo", { exact: true }));
  const [provisioned] = await db`select u.id, r.role from auth.users u
      join public.user_roles r on r.user_id=u.id where u.email=${memberMail} and r.company_id=${companyA}`;
  assert.equal(provisioned.role, "compras");
  pass("admin creates actual Auth account through form and authenticated server function");

  const duplicateDialog = await newUserForm(admin.page, memberMail);
  await visible(admin.page.getByText("Este e-mail já possui conta.", { exact: true }));
  assert.ok(await duplicateDialog.isVisible());
  assert.equal(
    await duplicateDialog.getByLabel("E-mail", { exact: true }).inputValue(),
    memberMail,
  );
  await button(duplicateDialog, "Cancelar").click();
  pass("duplicate account rejected with visible error and form preserved");

  const member = await context();
  await login(member.page, memberMail);
  await visible(heading(member.page, "Dashboard Executivo"));
  await settings(member.page);
  assert.equal(await member.page.getByLabel("Razão social", { exact: true }).isDisabled(), true);
  assert.equal(await button(member.page, "Salvar alterações").count(), 0);
  await tab(member.page, "Usuários e perfis").click();
  await visible(row(member.page, memberMail));
  assert.equal(await button(member.page, "Novo usuário").count(), 0);
  await member.page.goto(app + "/modulos/conciliacao");
  await visible(member.page.getByText("Seu perfil não acessa este módulo", { exact: true }));
  await member.page.goto(app + "/modulos/fornecedores");
  await visible(heading(member.page, "Fornecedores"));
  await visible(button(member.page, "Novo fornecedor"));
  await member.page.goto(app + "/modulos/documentos-fiscais");
  await visible(member.page.getByText("Seu perfil não acessa este módulo", { exact: true }));
  pass("read-only company settings, restricted direct fiscal URL and purchasing catalog access");

  await member.page.goto(app + "/dashboard");
  await visible(heading(member.page, "Dashboard Executivo"));
  await setActive(admin.page, memberMail, false);
  await member.page.reload();
  await visible(heading(member.page, "Acesso aguardando liberação"));
  await button(memberRow, "Perfis").click();
  const rolesDialog = admin.page.getByRole("dialog");
  await rolesDialog.locator('[id$="-compras"]').click();
  await rolesDialog.locator('[id$="-financeiro"]').click();
  await button(rolesDialog, "Salvar perfis").click();
  await hidden(rolesDialog);
  await visible(memberRow.getByText("Financeiro", { exact: true }));
  await visible(memberRow.getByText("Inativo", { exact: true }));
  await member.page.reload();
  await visible(heading(member.page, "Acesso aguardando liberação"));
  await setActive(admin.page, memberMail, true);
  await member.page.reload();
  await visible(heading(member.page, "Dashboard Executivo"));
  await member.page.goto(app + "/modulos/conciliacao");
  await visible(member.page.getByText("Módulo planejado para as próximas fases", { exact: true }));
  pass(
    "suspension, role edit without reactivation, explicit reactivation and updated module access",
  );

  const adminRow = row(admin.page, adminMail);
  await button(adminRow, "Perfis").click();
  const lastAdminDialog = admin.page.getByRole("dialog");
  await lastAdminDialog.locator('[id$="-admin"]').click();
  await lastAdminDialog.locator('[id$="-fiscal"]').click();
  await button(lastAdminDialog, "Salvar perfis").click();
  await visible(admin.page.getByText(/A empresa precisa manter ao menos um administrador ativo/));
  assert.ok(await lastAdminDialog.isVisible());
  await button(lastAdminDialog, "Cancelar").click();
  await visible(adminRow.getByText("Administrador", { exact: true }));
  pass("last administrator protection surfaces a recoverable form error");

  await admin.page.screenshot({ path: join(resultsDir, "desktop-users.png") });
  await admin.page.getByLabel("Empresa ativa").selectOption(companyB);
  await visible(heading(admin.page, "Configurações"));
  await tab(admin.page, "Empresa").click();
  await poll(
    "tenant B company form",
    async () =>
      (await admin.page.getByLabel("Razão social", { exact: true }).inputValue()) ===
      "Empresa E2E Beta",
  );
  assert.ok(await admin.page.getByLabel("Razão social", { exact: true }).isDisabled());
  await tab(admin.page, "Usuários e perfis").click();
  await visible(row(admin.page, adminMail));
  assert.equal(await row(admin.page, memberMail).count(), 0);
  assert.equal(await button(admin.page, "Novo usuário").count(), 0);
  pass("tenant switch clears prior view and applies different role in the second company");

  const mobile = await context({ width: 390, height: 844 });
  await mobile.page.goto(app + "/auth");
  await visible(heading(mobile.page, "Acesso à plataforma"));
  await assertNoOverflow(mobile.page);
  await mobile.page.screenshot({ path: join(resultsDir, "mobile-login.png") });
  await login(mobile.page, memberMail);
  await visible(heading(mobile.page, "Dashboard Executivo"));
  await assertNoOverflow(mobile.page);
  await button(mobile.page, "Alternar menu").click();
  await visible(mobile.page.getByRole("link", { name: "Configurações", exact: true }));
  await mobile.page.screenshot({ path: join(resultsDir, "mobile-navigation.png") });
  pass("mobile login, dashboard and accessible navigation without horizontal overflow");

  // The UI uses the real recovery endpoint, and Mailpit receives actual SMTP.
  const recovery = await context();
  await recovery.page.goto(app + "/auth");
  await recovery.page.getByLabel("E-mail", { exact: true }).fill(memberMail);
  await button(recovery.page, "Esqueci a senha").click();
  await visible(
    recovery.page.getByText("Se o e-mail existir, você receberá um link de redefinição.", {
      exact: true,
    }),
  );
  const recoveryLink = await mailLink(memberMail, "recovery");
  await recovery.page.goto(recoveryLink);
  await recovery.page.waitForURL("**/reset-password*");
  await visible(heading(recovery.page, "Nova senha"));
  await recovery.page.getByLabel("Senha", { exact: true }).fill(newPassword);
  await button(recovery.page, "Salvar senha").click();
  await recovery.page.waitForURL("**/dashboard");
  await visible(heading(recovery.page, "Dashboard Executivo"));
  await button(recovery.page, "Sair do sistema").click();
  await recovery.page.waitForURL("**/auth");
  await login(recovery.page, memberMail, newPassword);
  await visible(heading(recovery.page, "Dashboard Executivo"));
  pass("password recovery via actual SMTP link, browser password change and new login");

  // Invitation is an Auth service integration; the app currently provisions
  // users via provisional passwords, not an invitation button.
  const invited = await context();
  ok(
    await service.auth.admin.inviteUserByEmail(inviteMail, { redirectTo: app + "/reset-password" }),
    "invite",
  );
  const inviteLink = await mailLink(inviteMail, "invite");
  await invited.page.goto(inviteLink);
  await invited.page.waitForURL("**/reset-password*");
  await invited.page.getByLabel("Senha", { exact: true }).fill(invitedPassword);
  await button(invited.page, "Salvar senha").click();
  await visible(heading(invited.page, "Acesso aguardando liberação"));
  pass("Auth invitation SMTP link works without automatically granting a tenant membership");

  assert.deepEqual(browserErrors, [], "Unexpected unhandled browser errors.");
  console.log("BROWSER AND SMTP INTEGRATION PASSED");
} finally {
  await browser?.close();
  if (server && server.exitCode === null) server.kill("SIGTERM");
  await db.end();
  proxy.closeAllConnections();
  proxy.close();
}
