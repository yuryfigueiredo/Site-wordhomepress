# GUIA DE POSTAGEM MANUAL — o turno feito por você, modelo barato

Este guia é o caminho operacional diário do site **homeworldpress.com** nesta máquina
Windows (`C:\Users\Yury\Documents\Projetos Yury\Site HOMEWORLDPRESS.COM`).
O MacBook que rodava o timer queimou em dez/2026. Desde então **o relógio é a mão
manual**: uma sessão de agente (você) executa a rodada inteira, todos os dias, com os
mesmos comandos e os mesmos portões que o robô caro usava. Não existe atalho: o que
protege o site são as réguas medidas pelos scripts, não a sua confiança.

**A régua mora nos arquivos, não neste guia.** O contrato do texto é o
`pipeline/drafts/<slug>/prompt.md` gerado pelo `new-post.js`; o júri é o
`check-post.js`; a nota é o `score.js`; o teto é o `publish.js` lendo
`pipeline/cadence.json`. Este guia dá a ORDEM e o COMPORTAMENTO. Se um número aqui
divergir de um script ou do `prompt.md`, o script vence — e corrija este guia.

Leia também, nesta ordem, antes da primeira rodada: `AGENTS.md` (proibições e
mecanismos), `tools/PUBLISHING.md` (como o site vai ao ar). Eles explicam o PORQUÊ;
este guia é o PASSO A PASSO.

---

## 1. Estado atual (medido em 2026-12-18)

- **Relógio:** manual, nesta máquina. O workflow `.github/workflows/turno.yml` deve
  permanecer **desabilitado na aba Actions** do GitHub enquanto a mão manual for o
  relógio. O card de automação do Qoder no Windows está desligado. Não ligue nenhum
  dos dois sem decisão do dono.
- **Redator:** `node tools/write.js --check` responde **nenhum armado** aqui (sem
  `qodercli`, sem chaves de API no `.env`). Portanto **você mesmo escreve o
  `draft.json`**, seguindo o `prompt.md` à risca (passo 7 abaixo). Não rode
  `tools/turno.js` nem `tools/write.js` para gerar texto: eles vão parar vermelhos
  no portão de redator.
- **Foto:** o `.env` tem `UNSPLASH_ACCESS_KEY` — o `publish.js` busca foto real
  sozinho. Sem foto, a publicação aborta (é portão, não enfeite).
- **Régua de hoje** (`pipeline/cadence.json`): 2 verificações/dia (12:23 e 20:23
  BRT), teto de **2 publicações/dia UTC**, mínimo de **3h** entre peças, 1 troca de
  capa por rodada, 1 troca do Today's Picks por dia, piso da capa 6.5.
- **Commit local não empurrado:** existe um commit à frente de `origin/main`
  (`baff8b9`, retorno do Actions em modo PR). **Empurrar qualquer commit que toque
  `.github/workflows/turno.yml` reabilita o workflow na aba Actions** — dois
  relógios escrevendo em `pipeline/memory.json`. Antes de empurrar, avise o dono
  desse efeito; depois do push, o dono confere a aba Actions e desabilita de novo
  se a decisão for manter a mão manual.

## 2. Regras invioláveis (valem em toda rodada)

1. **Nunca `git push` sem aprovação explícita do dono nesta conversa.** Push é
   deploy (a Vercel publica a cada push em `main`). Nunca `--force`.
2. Nunca editar `css/styles.css`, cabeçalho, rodapé, identidade visual.
3. Nunca escrever card à mão dentro dos marcadores `<!-- hwp:auto:<slot>:start/end -->`
   nem fora deles para matéria do catálogo — quem regenera é o `build.js`.
4. Nunca inventar fonte, número, preço, citação ou produto. Só entra no texto o que
   está no brief/prompt. "We tested" só com `products[].tested=true` e protocolo em
   `test_notes`.
5. Nunca declarar a nota: `ranking.score` no draft reprova no check. A nota é do
   `score.js`.
6. Nunca rodar `pick-lead.js` "só para olhar" — ele compromete a pauta por 6h.
   Para olhar: `node tools/pick-lead.js --dry`.
7. Nunca editar `pipeline/memory.json`, `pipeline/scores.json` ou
   `pipeline/cadence.json` à mão para "destravar" uma rodada. Furar o teto
   (`--force-cadence`) é decisão do dono, com rastro.
8. Nunca criar conta, cadastro ou chamada paga. Chaves não passam pelo chat.
9. Sem npm, sem dependências novas, sem refatorar `tools/` durante a rodada.
   Seu trabalho é publicar a matéria do dia, não melhorar o pipeline.
10. Bateria de provas `.audit/` só pelo portão `node .audit/roda-provas.js`, e nunca
    durante uma rodada (ela escreve no próprio repo).

## 3. A rodada diária — sequência exata

Horário recomendado: **12:23 BRT** (e uma segunda, opcional, às **20:23 BRT** —
os horários declarados em `check_hours`, para a contabilidade da capa bater).
Uma rodada publica **no máximo uma peça**. Teto do dia e distância de 3h são
conferidos pelo `publish.js`; não tente publicar a segunda peça se a primeira
saiu há menos de 3h.

Trabalhe sempre na raiz do repo, no Git Bash. Cada passo só começa se o anterior
terminou como esperado.

### Passo 0 — árvore limpa e sincronizada

**Identidade git desta máquina:** não há `user.name`/`user.email` configurados, e
configurar está proibido. Todo commit manual usa a identidade do histórico do
repo, em um shot só (não persiste nada):

```bash
git -c user.name="Yury Figueiredo" -c user.email="yuryfigueiredo@hotmail.com" commit -m "..."
```

O commit interno do `publish.js` vai falhar por isso (`AVISO: commit local
falhou: Author identity unknown`) — os arquivos ficam staged; o passo 10 diz
como fechar o commit `publish:` à mão.

```bash
git status --short          # tem de sair vazio (ou só TURNO.md de rodada anterior)
git pull --ff-only          # se divergir, PARE e relate; nunca rebase de commit alheio
```

Árvore suja com trabalho do dono: pare e pergunte. Não faça `checkout -- .`,
`reset --hard`, `stash` nem `clean` para "limpar".

### Passo 1 — coleta

```bash
node tools/ingest.js
```

Esperado: linha `fila: N pautas acumuladas…`. Feed fora do ar é aviso, não erro.

### Passo 2 — rotação diária (Today's Picks)

```bash
node tools/build.js --daily
```

Vem ANTES do doctor: o portão `[picks]` exige o bloco de hoje no ar. Este build
não toca na capa nem nos contadores. Se falhar, a rodada para vermelha aqui.

### Passo 3 — manutenção

```bash
node tools/doctor.js --offline
```

**Erro aberto = a rodada para.** Nada publica com doctor vermelho. Leia o erro,
corrija a causa se ela for operacional (ex.: bloco de picks de ontem → rode o
passo 2 de novo); se for estrutural (asset sumido, régua divergente), pare e
relate ao dono. Warnings não bloqueiam.

### Passo 4 — cadência (leitura, sem escrita)

```bash
node tools/morning-check.js
```

Painel somente-leitura: teto do dia, última peça, fila, avisos. Se o teto do dia
UTC já foi atingido ou a última peça saiu há menos de 3h, **não escolha pauta**:
vá ao passo 12 (rodada sem publicação).

### Passo 5 — escolha da pauta (compromete a fonte)

```bash
node tools/pick-lead.js
```

Esperado: uma linha JSON com a pauta escolhida (`url`, `slug`, `pillar`,
`topic`…). A partir daqui a fonte fica `em_andamento` por 6h em `memory.json` —
se a rodada morrer, ela volta sozinha depois disso; não edite a memória à mão.

- Exit 2 / "sem rede": é fato DESTA máquina, não da pauta. Conecte a rede e tente
  de novo; nada foi marcado.
- "nenhuma pauta nova hoje": vá ao passo 12.

### Passo 6 — brief + contrato

```bash
node tools/ingest.js --show        # lista a fila numerada
node tools/new-post.js <n>         # n = número da pauta escolhida no passo 5
```

Ache o número conferindo a `url` que o `pick-lead` imprimiu. Saída:
`pipeline/drafts/<slug>/brief.json` + `prompt.md`.

### Passo 7 — VOCÊ escreve o texto

Abra e leia **inteiro** o `pipeline/drafts/<slug>/prompt.md`. Ele é o contrato:
voz, registro, byline, estrutura, fontes, alvo de palavras, teto de frase e o
output contract (schema exato do JSON). Escreva o arquivo
`pipeline/drafts/<slug>/draft.json` com o Write tool:

- **JSON puro**, sem cercas de código, sem prosa antes ou depois.
- Siga o schema do contrato campo a campo (`title`, `content`, `sources`,
  `products`, `photoQuery`, `ranking` etc. — o que o prompt declarar).
- `content` é HTML só com as tags permitidas pelo contrato.
- **Piso de palavras:** `ceil(alvo × 0.7)` — a linha exata já vem calculada no
  prompt (`tools/lib/word-floor.js` é a régua). Mire o alvo cheio, não o piso.
- **Frase ≤ 28 palavras** (o júri reprova acima de 30; o contrato declara 28 com
  folga). Escreva frases curtas de propósito; varie o ritmo; um parágrafo de uma
  frase e um parágrafo longo, como o contrato pede.
- `photoQuery`: 3–6 palavras em inglês nomeando a CENA que a foto deve mostrar
  (não o vocabulário da manchete). Sem ele o check reprova.
- Fontes: só as URLs do brief. Nada de fonte inventada, nada de número que não
  esteja na fonte.
- Não declare `ranking.score`. O julgamento vai em `ranking.thesis_strength`
  com a justificativa curta, como o contrato pede.

### Passo 8 — foto real, depois júri mecânico (laço de correção)

A foto vem ANTES do júri: o `check-post.js` reprova draft sem `image` (gate
`[image]`), e no turno automático o `garantirFoto` roda antes do check.

```bash
node tools/find-cover.js <slug>   # busca Unsplash → Pexels pela photoQuery; sem foto, aborta
node tools/check-post.js <slug>
```

- **Exit 0 (verde):** siga ao passo 9.
- **Exit 1:** leia `pipeline/drafts/<slug>/review.md`. Corrija **exatamente os
  pontos reprovados** no `draft.json` e rode de novo:
  - Texto **abaixo** do piso de palavras → EXPANDA (acrescente substance das
    fontes do brief, não enchimento).
  - Texto **acima** do piso → correção CIRÚRGICA: mexa só nas frases/trechos
    apontados, devolva o mesmo JSON do mesmo tamanho. Não reescreva o artigo
    inteiro por causa de uma frase.
  - Máximo de **6 tentativas** no total. Se a sexta reprovar, pare: a peça fica
    para revisão humana, a pauta volta à fila quando o `em_andamento` vencer
    (6h), e a rodada segue para o passo 12. Relate os pontos que não fecharam.

### Passo 9 — nota medida

```bash
node tools/score.js --draft <slug>
```

Esperado: nota 0–10 calculada por rubrica. **Quase-duplicata (≥72% de
sobreposição com o catálogo) bloqueia a publicação** — não force; relate e vá ao
passo 12. Nota abaixo do piso da capa (6.5) não bloqueia publicar, só não vira
capa.

### Passo 10 — publicação (commit local, NUNCA push)

```bash
node tools/publish.js <slug>
```

O script faz tudo: busca foto real (aborta sem foto), insere no catálogo, roda
`build.js` (gira a capa), `build-sitemap.js`, `build-feed.js`, `meta-pages.js`,
doctor, atualiza a memória e cria o **commit local `publish:`**.

- Se abortar por foto: leia o motivo. Tentar de novo é legítimo (a busca varia);
  placa SVG não substitui foto real. Sem foto depois de 2–3 tentativas, pare e
  relate — a issue de foto é do caminho automático, aqui o relato é seu.
- Se abortar por cadência: o travão está certo. Não use `--force-cadence` sem o
  dono pedir explicitamente.
- Se qualquer etapa falhar, o script restaura o catálogo sozinho. Confira
  `git status` antes de tentar de novo.
- **Commit interno falho por identidade (esperado nesta máquina):** o publish
  deixa tudo staged e imprime `AVISO: commit local falhou`. Feche o commit à mão,
  com a identidade de um shot só do passo 0 e a mensagem no padrão do histórico:

```bash
git -c user.name="Yury Figueiredo" -c user.email="yuryfigueiredo@hotmail.com" commit -m "publish: <título da matéria> (nota X.X)"
```

  Publicação sem commit é pior que rodada sem publicar: o teto do dia seguinte
  lê a memória, mas o histórico precisa do carimbo `publish:`.

### Passo 11 — diário da rodada

Acrescente ao `TURNO.md` (no fim do arquivo) um bloco curto, no estilo dos
existentes:

```markdown
# Turno manual — AAAA-MM-DD HH:MM BRT

- **coleta** — fila: N pautas
- **manutenção** — errors 0 | warnings N
- **peça** — <slug> · nota X.X · check verde na tentativa K · commit publish: <hash>
  (ou: **fim** — motivo de não publicar: teto / sem pauta / reprovada / duplicata / doctor vermelho)
```

```bash
git add TURNO.md
git commit -m "turno: manual AAAA-MM-DD"
```

### Passo 12 — rodada sem publicação

Se a rodada passou pela manutenção (passo 3 verde) mas não publicou (teto,
distância, sem pauta, reprovada, duplicata), ainda gire a capa — é o produto da
rodada:

```bash
node tools/build.js          # build completo: gira a capa (1 troca por rodada)
```

Confira no stdout `index-hero: +1 (capa rotacionada…)`. Se disser `capa mantida`
porque só há uma elegível, tudo bem — registre no diário. Commit do diário como
no passo 11. Se o doctor estava vermelho, NÃO rode o build completo: pare e
relate.

### Passo 13 — entrega ao dono (push só com aprovação)

Mostre ao dono um resumo de 5 linhas: peça publicada (título, nota, slug), commit
`publish:` local, estado do doctor, e o que falta (push). Pergunte:
**"posso empurrar para main? (isso publica no ar)"**.

Com aprovação explícita:

```bash
git push origin main
```

- Push recusado porque o remoto andou: `git pull --rebase`. Conflito em
  `TURNO.md`, HTML, `pipeline/state/*`, `sitemap.xml`, `vercel.json` → resolva a
  favor do que o build regenera (rode o build de novo se preciso). Conflito em
  `js/articles-db.js`, `pipeline/memory.json`, `pipeline/scores.json` → **PARE e
  relate**; nunca descarte o commit alheio.
- Push que inclua mudança em `.github/workflows/turno.yml`: lembre o dono do
  efeito (workflow volta a `active` na aba Actions) e peça para ele conferir a
  aba depois do push.
- Sem aprovação, os commits ficam locais e o site não muda. Isso é estado
  legítimo, não falha — relate que há peça pronta aguardando push.

A Vercel publica sozinha depois do push. Confira o deploy se o dono pedir;
rollback é botão no painel da Vercel, não git.

---

## 4. Socorros rápidos

| Sintoma | O que é | O que fazer |
|---|---|---|
| doctor `[picks]` vermelho na virada do dia | bloco de ontem no ar | `node tools/build.js --daily` e re-rodar o doctor |
| doctor `[cadence]` vermelho | régua ≠ agenda no arquivo | PARE. É decisão do dono mexer em `cadence.json`/workflow juntos |
| `pick-lead` exit 2, "sem rede" | Wi-Fi desta máquina | rede primeiro; nenhuma pauta foi marcada |
| check reprova `[length]` com texto no piso | arredondamento errado | o piso é `ceil(alvo*0.7)`, linha exata no prompt.md |
| check reprova frase longa | frase > 30 palavras medida dentro do bloco | quebre a frase apontada no review.md; não reescreva tudo |
| publish aborta "sem foto" | Unsplash/Pexels não acharam cena | confira o `photoQuery` (cena concreta, 3–6 palavras); tente de novo; sem foto, pare |
| `EPERM … rename` no build | antivírus segurando arquivo | o `atomic-write` já tenta 6×; se persistir, rode o build de novo |
| push recusado | remoto à frente | `git pull --rebase`; conflito em catálogo/memória/notas = pare e relate |
| rodada morreu no meio | `em_andamento` prende a pauta 6h | não edite memory.json; a pauta volta sozinha; registre no diário |

## 5. O que você NÃO faz para "ajudar"

- Não muda régua, provedor, agenda ou identidade visual para a rodada passar.
- Não cria script novo, não refatora `tools/`, não instala pacote.
- Não publica a segunda peça do dia "porque sobrou tempo" — o teto é 2 e a
  distância é 3h, e quem decide é o dono.
- Não empurra, não abre PR, não comenta em issue, não mexe no painel da Vercel
  sem o dono pedir nesta conversa.
- Não roda a bateria `.audit/` no meio da rodada.

## 6. Painel (opcional, fora da rodada)

`node tools/admin.js` sobe o painel local em `http://127.0.0.1:8099` — estado,
rascunhos, fila, notas. O PUBLICAR do painel só habilita com check verde. É
conveniência do dono; a rodada deste guia não depende dele.