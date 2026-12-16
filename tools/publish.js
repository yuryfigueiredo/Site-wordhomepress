/* publish.js — publica um rascunho aprovado. Só roda com check-post verde.
   Calcula a nota, insere no catálogo, reconstrói feeds/capa e sitemap, roda o
   doctor, atualiza a memória anti-repetição e faz commit local.
   Nunca faz push, nunca faz deploy.

   Uso: node tools/publish.js <slug> [--offline] [--force-cadence] [--no-commit] */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SLUG = process.argv[2];
const OFFLINE = process.argv.includes("--offline") ? ["--offline"] : [];
const NO_COMMIT = process.argv.includes("--no-commit") || process.env.HWP_NO_COMMIT === "1";
if (!SLUG || !/^[a-z0-9-]+$/.test(SLUG)) {
  console.error("uso: node tools/publish.js <slug>");
  process.exit(2);
}
const run = (script, args = []) => execFileSync(process.execPath, [path.join(ROOT, "tools", script), ...args], { cwd: ROOT, stdio: "pipe" }).toString();

const DIR = path.join(ROOT, "pipeline", "drafts", SLUG);
const draft = JSON.parse(fs.readFileSync(path.join(DIR, "draft.json"), "utf8"));

/* Retrato dos diretórios de imagem ANTES de qualquer busca. O abort restaura
   catálogo, HTML e notas, mas a foto baixada pelo find-cover.js e a placa
   escrita pelo make-cover.js ficam no disco: `git add images` do publish
   levaria a foto de uma matéria que nunca chegou ao ar. */
const IMG_DIRS = ["images/posts", "images/covers"];
const fotosAntes = new Set(
  IMG_DIRS.flatMap((d) => {
    try {
      return fs.readdirSync(path.join(ROOT, d)).map((f) => `${d}/${f}`);
    } catch {
      return [];
    }
  }),
);
function limparImagensOrfas() {
  const novas = [];
  for (const d of IMG_DIRS) {
    let arquivos = [];
    try {
      arquivos = fs.readdirSync(path.join(ROOT, d));
    } catch {}
    for (const f of arquivos) if (!fotosAntes.has(`${d}/${f}`)) novas.push(path.join(ROOT, d, f));
  }
  for (const p of novas) {
    try {
      fs.rmSync(p, { force: true });
    } catch {}
  }
  if (novas.length) console.error(`imagens desta publicação desfeitas: ${novas.length} arquivo(s) órfão(s) removido(s)`);
}

/* Toda saída sem publicação DEPOIS da busca de foto passa por aqui. Sem isso,
   um `check-post` reprovado ou um teto atingido deixava no disco o jpg que o
   find-cover acabava de baixar — e o `images/posts/<slug>.jpg` órfão é a foto
   de uma matéria que nunca existiu. No runner o `git clean -fdq` da rodada
   vermelha disfarçava; na máquina do dono, não. */
const sairSemPublicar = (code) => {
  limparImagensOrfas();
  process.exit(code);
};

/* Rede para o que NÃO passa por sairSemPublicar: uma exceção sem catch — um
   JSON.parse de score.json quebrado, um write que estoura — derruba o processo
   direto, e o jpg que o find-cover baixou ficava no disco como foto de matéria
   que nunca existiu. `publicadoOk` vira true quando a matéria está no catálogo
   E registrada: a partir daí a foto é devida e nada é apagado. */
let publicadoOk = false;
process.on("exit", (code) => {
  if (!publicadoOk && code !== 0) limparImagensOrfas();
});

/* ── busca automática de foto real ────────────────────────────────────── */
/* Sem foto real a publicação é abortada e o dono é avisado por issue no
   GitHub (o GitHub manda o e-mail). A placa SVG existia para não travar a
   rodada, mas virou o jeito fácil de publicar página feia: o leitor fecha e
   o Google indexa a matéria sem imagem. */
const ehFotoReal = (img) => img && /\.(jpg|jpeg|png|webp)$/i.test(img) && !img.startsWith("images/covers/");
const temFotoReal = () => ehFotoReal(draft.image) || ehFotoReal(draft.bookCover);
let logFoto = [];
if (!temFotoReal()) {
  console.log(`buscando foto real para ${SLUG}...`);
  let saida = "";
  try {
    saida = execFileSync(process.execPath, [path.join(ROOT, "tools", "find-cover.js"), SLUG], { cwd: ROOT, encoding: "utf8" });
  } catch (err) {
    /* exit 1 = nenhum candidato achou foto (o stdout traz o LOG_JSON);
       exit 2 = o próprio buscador quebrou. */
    saida = `${err.stdout || ""}`;
    if (!saida) console.error(`busca de foto quebrou: ${String(err.stderr || err.message).split("\n")[0]}`);
  }
  console.log(saida.trim());
  const m = saida.match(/LOG_JSON:(.+)/);
  if (m) {
    try {
      logFoto = JSON.parse(m[1]);
    } catch {}
  }
  Object.assign(draft, JSON.parse(fs.readFileSync(path.join(DIR, "draft.json"), "utf8")));
}

if (!temFotoReal()) {
  try {
    console.log(
      execFileSync(process.execPath, [path.join(ROOT, "tools", "notify-foto.js"), SLUG, draft.title || SLUG, JSON.stringify(logFoto)], {
        cwd: ROOT,
        encoding: "utf8",
      }).trim(),
    );
  } catch (err) {
    console.error(`aviso por issue NÃO enviado: ${String(err.stdout || err.message).split("\n").filter(Boolean).slice(-1)[0]}`);
  }
  console.error(`sem foto real — publicação abortada, nada foi alterado no catálogo`);
  sairSemPublicar(1);
}

/* ── teto de cadência: quantas matérias podem subir por dia ───────────── */
const cadence = JSON.parse(fs.readFileSync(path.join(ROOT, "pipeline", "cadence.json"), "utf8"));
const mem = require("./lib/memory");
const FORCAR = process.argv.includes("--force-cadence");
/* O furo é decisão humana e precisa deixar rastro: `furos` acumula qual travão
   teria barrado, sai no console (e portanto no TURNO.md) e vai marcado na
   memória, onde o doctor.js consegue contar dias depois. */
const furos = [];
const doneToday = require("./lib/cadence").publishedToday(ROOT);
if (doneToday >= cadence.max_publishes_per_day && !FORCAR) {
  console.error(`cadência: ${doneToday}/${cadence.max_publishes_per_day} publicação(ões) hoje.`);
  console.error("O teto existe para o site não virar fábrica de conteúdo — o robô continua checando fontes nas próximas rodadas.");
  console.error("Para publicar mesmo assim: node tools/publish.js " + SLUG + " --force-cadence");
  sairSemPublicar(1);
}
if (doneToday >= cadence.max_publishes_per_day) furos.push(`teto do dia (${doneToday}/${cadence.max_publishes_per_day})`);
/* Com rodadas perto da meia-noite UTC, o teto do dia viraria licença para
   publicar duas peças em sequência: a distância mínima vale entre publicações,
   não dentro do dia. */
const horasDesde = require("./lib/cadence").horasDesdeUltimaPublicacao(ROOT);
const minimoHoras = Number(cadence.min_hours_between_publishes || 0);
if (horasDesde !== null && minimoHoras && horasDesde < minimoHoras && !FORCAR) {
  console.error(`cadência: a última matéria está no ar há ${horasDesde.toFixed(1)}h (mínimo ${minimoHoras}h) — nada publicado.`);
  sairSemPublicar(1);
}
if (horasDesde !== null && minimoHoras && horasDesde < minimoHoras) furos.push(`distância mínima (${horasDesde.toFixed(1)}h < ${minimoHoras}h)`);

try {
  execFileSync(process.execPath, [path.join(ROOT, "tools", "check-post.js"), SLUG, ...OFFLINE], { cwd: ROOT, stdio: "pipe" });
} catch (err) {
  console.error("check-post reprovou — publicação abortada. Leia pipeline/drafts/" + SLUG + "/review.md");
  sairSemPublicar(1);
}

/* ── a nota: calculada por rubrica, não declarada pelo modelo ─────────── */
const SCORES_FILE = path.join(ROOT, "pipeline", "scores.json");
const scoresBackup = fs.existsSync(SCORES_FILE) ? fs.readFileSync(SCORES_FILE, "utf8") : null;
/* score.js --record já escreveu a nota quando a publicação ainda pode falhar.
   Sem devolver o arquivo, fica uma nota de uma matéria que nunca existiu — e é
   ela que o painel e o ranking mostram. */
const restaurarNotas = () => {
  if (scoresBackup !== null) fs.writeFileSync(SCORES_FILE, scoresBackup);
  else if (fs.existsSync(SCORES_FILE)) fs.unlinkSync(SCORES_FILE);
};
let scoreOut = "";
try {
  scoreOut = run("score.js", ["--draft", SLUG, "--record"]);
} catch (err) {
  console.error("score.js falhou — publicação abortada:\n" + (err.stdout || err.message));
  restaurarNotas();
  sairSemPublicar(1);
}
const score = JSON.parse(fs.readFileSync(path.join(DIR, "score.json"), "utf8"));
if (score.duplicate) {
  console.error("nota calculada indica quase-duplicata de matéria já publicada — publicação abortada.");
  console.error(scoreOut);
  restaurarNotas();
  sairSemPublicar(1);
}
console.log(scoreOut.trim());

const DB_FILE = path.join(ROOT, "js", "articles-db.js");
const backup = fs.readFileSync(DB_FILE, "utf8");

/* build.js e build-sitemap.js gravam HTML e sitemap antes do doctor rodar:
   restaurar só o catálogo deixava o site com uma matéria que não existe mais
   no banco. O snapshot cobre tudo que os dois builds tocam.
   memory.json e last_runs.json entram porque o workflow final faz `git add -A`
   com `if: always()`: se a publicação estourar depois de inserir o artigo, um
   registro órfão — ou um artigo no ar sem contabilidade nenhuma — seria
   commitado como "turno:" e empurrado mesmo com a rodada vermelha. */
const BUILD_OUTPUTS = [
  "js/articles-db.js",
  "sitemap.xml",
  "index.html",
  "culture.html",
  "tech.html",
  "science.html",
  "pipeline/state/hero-fallback.html",
  /* As duas réguas da capa entram no retrato porque build.js as reescreve a
     cada rodada e elas agora são versionadas: sem isso, um abort deixaria o
     estado dizendo que a capa trocou quando a troca foi desfeita. */
  "pipeline/state/cover-state.json",
  "pipeline/memory.json",
  "voice/state/last_runs.json",
  "vercel.json",
];
const snapshot = new Map(
  BUILD_OUTPUTS.map((f) => [f, fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f)) : null])
);

const entry = {
  id: draft.id,
  title: draft.title,
  kicker: draft.kicker,
  category: draft.category,
  subtopic: draft.subtopic,
  /* "by Fulano" copiado da fonte virava "BY BY FULANO" na capa: o catálogo grava
     só o nome. */
  author: String(draft.author || "").replace(/^\s*by\s+/i, "").trim(),
  role: draft.role || null,
  date: draft.date,
  readTime: draft.readTime,
  isHeroLead: false,
  image: draft.image,
  imageAlt: draft.imageAlt || null,
  bookCover: draft.bookCover || null,
  dek: draft.dek,
  affiliateBox: draft.affiliateBox || null,
  content: draft.content,
  sources: Array.isArray(draft.sources) ? draft.sources : [],
  evidenceLevel: draft.evidence_level || null,
};
const serialized = JSON.stringify(entry, null, 2)
  .split("\n")
  .map((l, i) => (i ? "    " + l : l))
  .join("\n");

const anchor = backup.match(/\n(\s*)articles:\s*\[/);
if (!anchor) {
  console.error("não achei o array articles: em js/articles-db.js — nada foi alterado");
  sairSemPublicar(1);
}
const insertAt = backup.indexOf("[", anchor.index) + 1;
fs.writeFileSync(DB_FILE, backup.slice(0, insertAt) + `\n${serialized},` + backup.slice(insertAt));

/* Conferência da inserção: o catálogo é lido pelo site com window.HWP_DATABASE,
   e a memória anti-duplicata só enxerga as fontes que estão no arquivo. Se a
   inserição sair torta ( vírgula, escaping do content), a matéria sobe sem
   sources e a fila volta a oferecer a mesma notícia amanhã — foi exatamente
   assim que guardian-september-roundup ficou invisível para o portão. */
try {
  const w = {};
  new Function("window", fs.readFileSync(DB_FILE, "utf8"))(w);
  const gravada = (w.HWP_DATABASE.articles || []).find((a) => a.id === draft.id);
  if (!gravada) throw new Error("a matéria não aparece no catálogo re-lido");
  if (!Array.isArray(gravada.sources) || gravada.sources.length !== entry.sources.length) {
    throw new Error(`sources perdidas na inserção (${gravada.sources && gravada.sources.length} ≠ ${entry.sources.length})`);
  }
  if (gravada.content !== entry.content) throw new Error("o corpo da matéria mudou durante a inserção");
} catch (err) {
  /* Mesmo caminho do abort: meia dúzia de linhas de restauração paralela foi o
     que deixou HTML no ar sem catálogo em 2026-11-05. */
  abort(`inserção no catálogo rejeitada: ${err.message}`);
}

function abort(why) {
  limparImagensOrfas();
  for (const [file, content] of snapshot) {
    const abs = path.join(ROOT, file);
    if (content === null) fs.rmSync(abs, { force: true });
    else fs.writeFileSync(abs, content);
  }
  /* O retrato não cobre a-<id>.html: com o catálogo já restaurado, o gerador
     apaga o arquivo da matéria que não chegou a existir. */
  try { run("meta-pages.js"); } catch {}
  if (scoresBackup !== null) fs.writeFileSync(SCORES_FILE, scoresBackup);
  else if (fs.existsSync(SCORES_FILE)) fs.unlinkSync(SCORES_FILE);
  console.error(`${why} — catálogo, HTML, sitemap e notas restaurados, nada publicado`);
  process.exit(1);
};

let buildLog = "";
try {
  /* A placa SVG só existe para matéria sem foto de banco. Com foto real o card
     e o hero usam o jpg baixado (build.js: se a imagem não é images/covers/,
     ela vai direto), então chamar make-cover aqui só gerava trabalho — e até
     2026-11-06 gerava abort: o portão dele saía com exit 1 e o catch desfazia a
     publicação inteira. */
  if (!temFotoReal()) buildLog += run("make-cover.js", ["--from-db", draft.id]);
  buildLog += run("build.js");
  buildLog += run("build-sitemap.js");
  /* O feed RSS é o aviso que agregador e buscador recebem de que saiu matéria
     nova. Ficar de fora desta lista é como o feed passou 5 publicações parado
     no Hubble enquanto o doctor continuava verde: nada conferia o arquivo.
     O retrato para o abort é tirado AQUI, e não no bloco lá em cima: esta é a
     primeira linha que reescreve o feed na rodada, e um retrato nulo faria o
     abort apagar o feed inteiro do disco. */
  snapshot.set("feed.xml", fs.existsSync(path.join(ROOT, "feed.xml")) ? fs.readFileSync(path.join(ROOT, "feed.xml")) : null);
  buildLog += run("build-feed.js");
  buildLog += run("meta-pages.js");
} catch (err) {
  abort(`build falhou: ${err.message}`);
}
try {
  execFileSync(process.execPath, [path.join(ROOT, "tools", "doctor.js"), "--offline"], { cwd: ROOT, stdio: "pipe" });
} catch (err) {
  abort("doctor encontrou erros depois da inserção");
}

const lastRuns = require("./lib/lastRuns");
/* Telemetria de estilo, não portão: com o artigo já inserido no catálogo, um
   JSON quebrado aqui matava a publicação no meio e o `git add -A` do workflow
   empurrava a matéria ao ar sem commit "publish:" e sem registro. */
const runs = lastRuns.ler(ROOT);
const sc = draft.self_check || {};
let BRIEF = {};
try { BRIEF = JSON.parse(fs.readFileSync(path.join(DIR, "brief.json"), "utf8")); } catch {}
/* O contrato não tem campo register — quem sabe o registro é o brief. Sem
   isso a memória era gravada em runs["undefined"] e a regra anti-repetição
   nunca pegava a peça anterior. */
const REGISTER = BRIEF.register || draft.register || "analyst";
runs.runs[REGISTER] = {
  id: draft.id,
  date: new Date().toISOString().slice(0, 10),
  opening_move: sc.opening_move || "",
  ending_move: sc.ending_move || "",
  title_pattern: draft.title.toLowerCase().split(/\s+/).slice(0, 4).join(" "),
  humor_lines: Number(sc.humor_lines || 0),
};
runs.updated = new Date().toISOString();
try {
  lastRuns.gravar(ROOT, runs);
} catch (err) {
  abort(`registro de estilo falhou: ${String(err.message).split("\n")[0]}`);
}

const hoje = new Date().toISOString().slice(0, 10);
/* A memória é o que o teto lê: escrita aqui, versionada, e presente no runner
   em qualquer forma de publicação — local ou Actions. A URL da pauta vai junto
   com as URLs citadas, senão o pick-lead reoferece a mesma notícia amanhã.
   Estourar aqui deixaria o artigo no ar sem registro — o teto leria 0/1 e a
   rodada seguinte repetiria a fonte. abort() desfaz a publicação em vez disso. */
try {
  mem.registrarPublicacao(ROOT, [BRIEF.meta && BRIEF.meta.lead_url, ...entry.sources.map((s) => s && s.url)], draft.id, score.score, FORCAR && furos.length > 0);
} catch (err) {
  abort(`registro na memória falhou: ${String(err.message).split("\n")[0]}`);
}
/* Daqui para frente a matéria está no ar e registrada: a foto é dela, e o
   retrato de órfãs não apaga mais nada (o commit local, logo abaixo, só pode
   falhar por lock de índice — e isso é AVISO, não desfazer publicação). */
publicadoOk = true;

/* Duas coisas no mesmo repositório ao mesmo tempo é normal no Actions: o job
   setup-node commita telemetria enquanto o robô publica, e o git trava o índice
   e sai com erro. Antes esse erro caía num catch mudo: o "publish:" nunca
   apareceu no histórico e o teto diário do turno seguinte leu 0/1. */
const esperaSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function gitTenta(args, tentativas = 4) {
  for (let i = 1; ; i++) {
    try {
      return execFileSync("git", args, { cwd: ROOT, stdio: "pipe" }).toString();
    } catch (err) {
      const msg = `${err.stdout || ""}${err.stderr || ""}${err.message || ""}`.trim();
      if (!/index\.lock|cannot lock ref|cannot create repository/.test(msg) || i >= tentativas) {
        throw new Error(msg.slice(0, 300));
      }
      esperaSync(2000);
    }
  }
}

let commitNote = "sem repositório git: commit pulado (rode git init quando quiser histórico)";
if (NO_COMMIT) {
  commitNote = "commit adiado (--no-commit: será consolidado pelo runner)";
} else {
  try {
    gitTenta(["rev-parse", "--is-inside-work-tree"]);
    /* As duas réguas da capa entram aqui porque build.js as reescreveu nesta
       rodada: sem commit local, quem roda o robô na máquina e no Actions passa a
       ver estados diferentes da mesma meta. */
    const files = ["js/articles-db.js", "sitemap.xml", "feed.xml", "voice/state/last_runs.json", "pipeline/scores.json", "pipeline/memory.json", "index.html", "culture.html", "tech.html", "science.html", "images", "vercel.json", "pipeline/state/cover-state.json", "pipeline/state/hero-fallback.html"];
    for (const f of files) gitTenta(["add", f]);
    /* glob como pathspec: o git expande e o commit cobre também órfão removido */
    gitTenta(["add", "--", "a-*.html", "r-*.html"]);
    gitTenta(["commit", "-m", `publish: ${draft.title} (nota ${score.score})`]);
    const sujeito = gitTenta(["log", "-1", "--pretty=%s"]).trim();
    commitNote = sujeito.startsWith("publish:") ? "commit local criado (push não foi feito)" : `AVISO: HEAD é "${sujeito}" — o commit "publish:" não aconteceu`;
  } catch (err) {
    commitNote = `AVISO: commit local falhou: ${String(err.message).split("\n")[0]}`;
  }
}

console.log(`publicado localmente: ${draft.id} · nota ${score.score}/10`);
console.log(buildLog.trim());
console.log(commitNote);
console.log(`cadência hoje: ${require("./lib/cadence").publishedToday(ROOT, hoje)}/${cadence.max_publishes_per_day}`);
if (FORCAR && furos.length)
  console.log(`⚠ cadência FURADA com --force-cadence: ${furos.join(" + ")} — registrado como forcada:true em pipeline/memory.json`);
else if (FORCAR)
  console.log("--force-cadence passado, mas nenhum travão estava ativo; nada foi furado.");
console.log("deploy continua sendo decisão sua: nada foi enviado para nenhum servidor.");
