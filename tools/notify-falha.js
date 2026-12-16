/* notify-falha.js — alerta unificado de falha do turno editorial.
   Em --fail: abre uma única Issue "[Bot] Falha no turno editorial" ou comenta
   nela se já estiver aberta (sem spam de Issues duplicadas).
   Em --resolve: comenta e fecha automaticamente a Issue aberta quando uma
   rodada seguinte volta a fechar verde.

   Uso:
     node tools/notify-falha.js --fail [--stage "..."] [--reason "..."] [--dry]
     node tools/notify-falha.js --resolve [--summary "..."] [--dry]          */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const ISSUE_TITLE = "[Bot] Falha no turno editorial";
const ARGS = process.argv.slice(2);
const FAIL = ARGS.includes("--fail");
const RESOLVE = ARGS.includes("--resolve");
const DRY = ARGS.includes("--dry");

function argVal(flag) {
  const i = ARGS.indexOf(flag);
  return i >= 0 && ARGS[i + 1] && !ARGS[i + 1].startsWith("--") ? ARGS[i + 1] : "";
}

if (FAIL === RESOLVE) {
  console.error('uso: node tools/notify-falha.js --fail|--resolve [--stage "..."] [--reason "..."] [--summary "..."] [--dry]');
  process.exit(2);
}

function repoFromGit() {
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8" }).trim();
    const m = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

const REPO = process.env.GITHUB_REPOSITORY || repoFromGit();

function runUrl() {
  const srv = process.env.GITHUB_SERVER_URL || "https://github.com";
  const repo = REPO;
  const runId = process.env.GITHUB_RUN_ID;
  return repo && runId ? `${srv}/${repo}/actions/runs/${runId}` : null;
}

function readTurnoMd() {
  const p = path.join(ROOT, "TURNO.md");
  if (!fs.existsSync(p)) return "(TURNO.md ausente)";
  const txt = fs.readFileSync(p, "utf8").trim();
  return txt.length > 4000 ? txt.slice(0, 4000) + "\n\n...(truncado)" : txt;
}

function buildFailBody() {
  const stage = argVal("--stage") || "turno.yml";
  const reason = argVal("--reason") || "falha na execução";
  const url = runUrl();
  return [
    `**Timestamp (UTC):** ${new Date().toISOString()}`,
    `**Etapa:** \`${stage}\``,
    `**Motivo:** ${reason}`,
    ...(url ? [`**Run no Actions:** ${url}`] : []),
    "",
    "### Diário (`TURNO.md`)",
    "```markdown",
    readTurnoMd(),
    "```",
  ].join("\n");
}

function buildResolveBody() {
  const summary = argVal("--summary") || "rodada concluída com sucesso";
  const url = runUrl();
  return [
    `Rodada editorial voltou a fechar **verde** em ${new Date().toISOString()}.`,
    "",
    `- **Resumo:** ${summary}`,
    ...(url ? [`- **Run no Actions:** ${url}`] : []),
    "",
    "Fechando esta Issue automaticamente.",
  ].join("\n");
}

async function api(method, urlPath, body) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN ausente");
  const res = await fetch(`https://api.github.com${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/vnd.github+json",
      "User-Agent": "homeworld-press-bot",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`GitHub REST ${method} ${urlPath} → HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

async function findOpenIssue() {
  const list = await api("GET", `/repos/${REPO}/issues?state=open&per_page=100`);
  return list.find((i) => !i.pull_request && i.title === ISSUE_TITLE) || null;
}

(async () => {
  if (DRY) {
    console.log(`[dry] repo=${REPO || "(desconhecido)"} mode=${FAIL ? "fail" : "resolve"}`);
    console.log(FAIL ? buildFailBody() : buildResolveBody());
    process.exit(0);
  }
  if (!REPO) {
    console.error("notify-falha: repositório não identificado — alerta NÃO enviado");
    process.exit(1);
  }
  const open = await findOpenIssue();
  if (FAIL) {
    const body = buildFailBody();
    if (open) {
      await api("POST", `/repos/${REPO}/issues/${open.number}/comments`, { body });
      console.log(`notify-falha: comentário adicionado na issue #${open.number}`);
    } else {
      const created = await api("POST", `/repos/${REPO}/issues`, { title: ISSUE_TITLE, body });
      console.log(`notify-falha: issue #${created.number} criada em ${REPO}`);
    }
  } else {
    if (!open) {
      console.log("notify-falha: nenhuma issue de falha aberta");
      process.exit(0);
    }
    await api("POST", `/repos/${REPO}/issues/${open.number}/comments`, { body: buildResolveBody() });
    await api("PATCH", `/repos/${REPO}/issues/${open.number}`, { state: "closed" });
    console.log(`notify-falha: issue #${open.number} comentada e fechada`);
  }
})().catch((err) => {
  console.error(`notify-falha: ${err.message}`);
  process.exit(1);
});
