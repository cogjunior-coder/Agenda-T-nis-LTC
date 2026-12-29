# Reserva de Quadras de Tênis — Lindóia Tênis Clube

Site de marcação das quadras do LTC, publicado com **GitHub + Supabase + Vercel** (a mesma receita do Ranking).

| Peça | Para que serve |
|---|---|
| **Supabase** | Banco de dados e login dos sócios. Também guarda todas as regras: abertura da agenda às 8h (sáb, dom e seg na sexta), nada de reservas em sequência, cancelamento até a hora do jogo, bloqueio e adimplência. |
| **GitHub** | Guarda os arquivos do site. |
| **Vercel** | Publica o site na internet e atualiza sozinho sempre que um arquivo muda no GitHub. |

## Arquivos do pacote

| Arquivo | O que é | Precisa mexer? |
|---|---|---|
| `index.html` | A página do site | Não |
| `app.js` | O funcionamento da página | Não |
| `config.js` | Endereço e chave do seu Supabase | **Sim, 1 vez (passo 4)** |
| `supabase.sql` | Cria as tabelas e as regras no banco | Só rodar (passo 2) |
| `logo.png` | Logo do LTC | Não |
| `manifest.json` e pasta `icons` | Ícone e nome do atalho na tela de início do celular | Não |
| `sw.js`, `package.json`, pasta `api` | Notificações no celular e hora oficial do site (servidor no Vercel) | Não |
| `supabase_notificacoes.sql` | Fila e agendador das notificações | Só rodar 1 vez |
| `README.md` | Este passo a passo | Não |

Separe uns **40 minutos** para fazer tudo com calma. Siga os passos na ordem.

---

## Passo 1 — Criar o projeto no Supabase

1. Entre em **supabase.com** com a mesma conta do Ranking.
2. Clique em **New project**.
   - **Name:** `ltc-reservas`
   - **Database Password:** crie uma senha forte e **guarde-a**. Ela é do banco, não é a senha de login no site.
   - **Region:** *South America (São Paulo)*.
3. Clique em **Create new project** e espere uns 2 minutos, até o painel ficar pronto.

> 💡 O plano gratuito permite **2 projetos ativos**. Se o Ranking já usa um, este será o segundo. Um projeto grátis "dorme" depois de 7 dias sem nenhum acesso, mas um site de reservas usado todo dia não chega a dormir.

## Passo 2 — Criar as tabelas e as regras (rodar o `supabase.sql`)

1. No menu da esquerda, abra **SQL Editor**.
2. Clique em **New query** (ou no **+**).
3. Abra o arquivo `supabase.sql` no Bloco de Notas, selecione tudo (**Ctrl+A**), copie (**Ctrl+C**) e cole no editor (**Ctrl+V**).
4. Clique em **Run** (ou aperte **Ctrl+Enter**).
5. Deve aparecer **"Success. No rows returned"**.

> Se o Supabase perguntar sobre *"destructive operations"*, pode confirmar com **Run this query**. É só o script recriando o que ele mesmo cria.

### 2.1 — Cadastrar você como administrador

> Já tinha rodado a versão antiga do `supabase.sql` (com matrícula)? Rode o arquivo novo inteiro por cima: ele troca a matrícula por CPF sem apagar nada. Se você já tinha se cadastrado, corrija o seu registro com:
> `update public.socios set cpf = '123.456.789-09' where email = 'seu-email@exemplo.com';`

Ainda no SQL Editor, abra uma **nova query**. Cole o comando abaixo, **trocando** o nome, o CPF e o e-mail pelos seus, e clique em **Run**:

```sql
insert into public.socios (nome, cpf, email, perfil)
values ('Celso Guimarães', '123.456.789-09', 'seu-email@exemplo.com', 'admin');
```

O CPF pode ir só com números ou com pontos e traço — o banco guarda só os números e confere se é um CPF válido. Isso é o seu **pré-cadastro**. A conta com senha você cria depois, no próprio site (passo 7).

## Passo 3 — Ajustar o login (Authentication)

O e-mail automático do Supabase grátis só entrega para a equipe do projeto e tem um limite baixíssimo de envios. Por isso a confirmação por e-mail fica **desligada**. A segurança vem do pré-cadastro: só cria conta quem tem **CPF + e-mail** cadastrados pelo administrador.

1. Menu da esquerda: **Authentication** → **Sign In / Providers** (em algumas versões: *Providers* → *Email*).
2. Deixe **ligado**: *Allow new users to sign up*. Sem isso, ninguém cria conta.
3. Em **Email**, **desligue** *Confirm email*.
4. Clique em **Save**.

> Os nomes dos menus do Supabase às vezes mudam um pouco, mas as opções são essas.

## Passo 4 — Pegar o endereço e a chave e colar no `config.js`

1. No Supabase, clique no botão **Connect**, no alto da tela, ou vá em **Project Settings** → **API Keys**.
2. Copie dois valores:
   - **Project URL**, algo como `https://abcdefghijk.supabase.co`.
   - **Publishable key**, que começa com `sb_publishable_...`. Em projetos mais antigos ela aparece como **anon public**.
3. Abra o `config.js` no Bloco de Notas e substitua os dois `COLE_AQUI`:

```js
window.LTC_CONFIG = {
  supabaseUrl: 'https://abcdefghijk.supabase.co',
  supabaseAnonKey: 'sb_publishable_xxxxxxxxxxxxxxxx',
  recuperarSenhaPorEmail: false
};
```

4. Salve o arquivo.

> ⚠️ **Nunca** use a chave **secret** / **service_role**. Ela dá poder total sobre o banco e ficaria exposta no site. A *publishable* pode ficar pública sem problema, porque quem protege os dados são as regras de segurança (RLS) criadas pelo `supabase.sql`.

## Passo 5 — Subir os arquivos para o GitHub

1. Entre em **github.com** e clique em **New** (botão verde) para criar um repositório.
   - **Repository name:** `ltc-reservas`
   - Pode ser **Private**, porque a Vercel funciona com repositório privado.
   - Clique em **Create repository**.
2. Na página do repositório recém-criado, clique em **uploading an existing file**, ou em **Add file → Upload files**.
3. Arraste os 6 arquivos: `index.html`, `app.js`, `config.js` (já editado), `supabase.sql`, `logo.png` e `README.md`.
4. Lá embaixo, clique em **Commit changes**.

## Passo 6 — Publicar na Vercel

1. Entre em **vercel.com**, com a mesma conta do Ranking (login pelo GitHub).
2. Clique em **Add New… → Project**.
3. Na lista, ache `ltc-reservas` e clique em **Import**.
   - Se ele não aparecer, clique em *Adjust GitHub App Permissions* e libere o repositório.
4. Em **Framework Preset**, escolha **Other**. Não mexa em mais nada: o site não precisa de "build".
5. Clique em **Deploy**. Em menos de 1 minuto aparece o endereço, algo como `ltc-reservas.vercel.app`. 🎉

### 6.1 — Avisar o Supabase do endereço do site

No Supabase: **Authentication → URL Configuration** → em **Site URL**, cole o endereço da Vercel (ex.: `https://ltc-reservas.vercel.app`) → **Save**.

## Passo 7 — Primeiro acesso e pré-cadastro dos sócios

1. Abra o site → **Entrar** → **Criar conta**. Use o **mesmo CPF e o mesmo e-mail** do passo 2.1 e escolha uma senha (mínimo 8 caracteres).
2. Pronto: você entra como **Administrador**, e a aba **Administração** aparece.
3. Em **Administração → Pré-cadastro**, inclua os sócios (nome, CPF, e-mail), os **dois professores** (perfil *Professor*) e marque quem está **inadimplente**.
4. Em **Bloqueios**, cadastre os **horários fixos** (grupos e vagas garantidas, com a descrição que aparece na agenda) e as **aulas fixas** dos professores.
5. Avise os sócios: eles entram no site, clicam em **Criar conta** e usam o CPF e o e-mail que estão no pré-cadastro.

## Teste rápido depois de publicar ✅

- [ ] Sem login, a agenda aparece, mas nenhum horário pode ser reservado.
- [ ] Criar conta com um CPF que não está no pré-cadastro → aparece o aviso de "CPF e e-mail não conferem".
- [ ] Um sócio de teste reserva um horário; tentar um segundo horário no mesmo dia → é recusado.
- [ ] A agenda de amanhã só libera a partir das 8h. Na sexta, às 8h, liberam sábado, domingo e segunda.
- [ ] O botão **Imprimir agenda (PDF)** baixa o PDF em A4 paisagem (os botões de impressão só aparecem para administradores).
- [ ] O quadro **Tempo em Porto Alegre** mostra os 7 dias.
- [ ] Abrir o site em dois celulares: uma reserva feita num aparece no outro em segundos.

---

## Atalho na tela de início do celular

O site tem ícone próprio (logo do LTC no fundo branco) e abre como um aplicativo:
- **iPhone (Safari):** abra o site → botão **Compartilhar** (quadrado com a seta) → **Adicionar à Tela de Início** → **Adicionar**.
- **Android (Chrome):** abra o site → menu **⋮** → **Adicionar à tela inicial** (ou **Instalar app**).

## Notificações no celular

Arquivos: `sw.js` (recebe as notificações no celular), pasta `api` (funções do servidor no Vercel), `package.json` e `supabase_notificacoes.sql`.

1. **Supabase → SQL Editor → New query:** cole o `supabase_notificacoes.sql` inteiro e clique em **Run**.
   Ele liga o agendador do Supabase, que chama o site a cada minuto para enviar a fila e os lembretes.
2. **Supabase → Project Settings → API Keys → Secret keys:** copie a chave `sb_secret_…` (ícone do olho para mostrar; se não houver, **Add new secret key**).
3. **Vercel → projeto → Settings → Environment Variables:** crie `SUPABASE_SECRET_KEY` com essa chave → **Save**.
   ⚠️ Essa chave é secreta: ela fica **só** no Vercel. Nunca coloque no `config.js` nem no GitHub.
4. **GitHub → Add file → Upload files:** arraste os arquivos novos e alterados, incluindo a **pasta `api` inteira**, e clique em **Commit changes**.
5. Se a variável foi criada depois da última publicação: **Vercel → Deployments → ⋯ → Redeploy**.
6. **Conferir:** abra `https://agendatenis-ltc.vercel.app/api/push-key`. Deve aparecer `{"publicKey":"…"}`.
   Se aparecer um erro, a chave do passo 3 está faltando ou errada.
7. **Botão para os sócios:** o `config.js` já vem com `notificacoes: true`. Para esconder o botão "Ativar notificações", troque por `false` e suba o arquivo no GitHub.
8. **No celular:** abra o site pelo ícone da tela de início, entre na conta e, em **Minhas reservas**, toque em **Ativar notificações**. Chega uma notificação de teste.

O que é enviado automaticamente:

| Notificação | Para quem | Quando |
|---|---|---|
| Você foi incluído num jogo | o parceiro | na hora em que alguém o marca |
| Jogo marcado para você | o titular | quando a administração reserva em nome dele |
| Jogo cancelado | os parceiros (cancelado pelo titular) ou todos (pela administração ou bloqueio) | na hora |
| Reservas bloqueadas / liberadas | o sócio | quando a administração bloqueia ou desbloqueia |
| Aviso do clube | todos com notificações ativadas | **Administração → Avisos** |

No iPhone, as notificações só funcionam com o site aberto pelo **ícone da tela de início** (iOS 16.4 ou mais novo).

## Atualização de dezembro/2026 — tudo de uma vez

Inclui: fim do check-in e da penalidade automática, cancelamento até a hora do jogo, **Bloquear 7 dias** pela administração, reserva em nome de outro sócio, o novo nome **Reserva de Quadras de Tênis** e as **notificações no celular**.

1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` novo inteiro → **Run**. Ele altera regras e acrescenta duas colunas; nada é apagado.
2. **Supabase → SQL Editor → New query:** cole o `supabase_notificacoes.sql` inteiro → **Run**. Ele liga o agendador que envia as notificações a cada minuto.
3. **Supabase → Project Settings → API Keys → Secret keys:** copie a chave `sb_secret_…` (ícone do olho para mostrar; se não houver, **Add new secret key**).
4. **Vercel → projeto → Settings → Environment Variables:** em *Key* escreva `SUPABASE_SECRET_KEY`, em *Value* cole a chave → **Save**.
   ⚠️ Essa chave fica **só** no Vercel. Nunca no `config.js` nem no GitHub.
5. **GitHub → Add file → Upload files:** arraste `index.html`, `app.js`, `config.js`, `sw.js`, `manifest.json`, `package.json`, `supabase.sql`, `supabase_notificacoes.sql`, `README.md` e a **pasta `api` inteira** (arraste a pasta) → **Commit changes**. A Vercel publica sozinha em cerca de 1 minuto.
6. **Conferir:** abra `https://agendatenis-ltc.vercel.app/api/push-key`. Deve aparecer `{"publicKey":"…"}`.
   Apareceu um erro? **Vercel → Deployments → ⋯ → Redeploy** e confira de novo. Se continuar, a chave do passo 4 está faltando ou errada.
7. Abra o site e recarregue com **Ctrl+F5**. O topo agora diz **Reserva de Quadras de Tênis**.
8. **Teste no seu celular:** abra o site pelo **ícone da tela de início**, entre na conta e, em **Minhas reservas**, toque em **Ativar notificações**. Chega uma notificação de teste. Depois, em **Administração → Avisos**, envie um aviso para você mesmo.

> Se as notificações derem problema, o resto do site continua funcionando. Para esconder o botão dos sócios enquanto resolve, troque `notificacoes: true` por `false` no `config.js` e suba de novo.

### Ajustes de 11/12/2026 (depois da atualização acima)

- **Minhas reservas** mostra só os jogos em aberto: o jogo some quando termina; o cancelado some 24 h depois do horário marcado. O histórico completo fica no Supabase (Table Editor → reservas).
- **Hora do site:** a tela segue a hora oficial do servidor, no fuso de Porto Alegre, mesmo com o celular atrasado, adiantado ou em outro fuso (arquivo `api/hora.js`).

Para aplicar: **GitHub → Add file → Upload files**, arraste o `app.js`, o `README.md` e a **pasta `api` inteira** → **Commit changes**. Conferir: `https://agendatenis-ltc.vercel.app/api/hora` mostra `{"agora":…}`.

### Ajuste de 15/12/2026 — abertura da agenda na sexta

- Cada dia continua abrindo às **8h do dia anterior** (segunda abre terça, terça abre quarta…).
- **Na sexta, às 8h, abrem juntos sábado, domingo e segunda.** A agenda passa a mostrar uma aba para cada dia aberto (ex.: Hoje · Amanhã · Dom · Seg).
- Os botões **Imprimir agenda (PDF)** e **Imprimir fim de semana / antecipado** aparecem só para administradores.

Para aplicar:
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro → **Run**. Nada é apagado; só a regra de abertura muda.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `index.html`, `supabase.sql` e `README.md` → **Commit changes**.
3. Depois que a Vercel publicar (cerca de 1 minuto), abra o site e aperte **Ctrl+F5**.

### Ajuste de 17/12/2026 — importar a lista de sócios em Excel ou CSV

- Em **Administração → Pré-cadastro → Importar lista**, clique em **Escolher arquivo** e envie a planilha do clube em **Excel (.xlsx)** ou **CSV**.
- A primeira linha deve ter os títulos **Nome**, **CPF** e **E-mail** (em qualquer ordem). A coluna **Situação** (Adimplente/Inadimplente) e a coluna **Perfil** (Sócio/Professor/Administrador) são opcionais: sem elas, todos entram como sócio adimplente.
- Antes de incluir, o site mostra um resumo: quantos são novos, quantos já estavam cadastrados (ficam como estão) e as linhas com problema (CPF inválido, e-mail em branco, CPF ou e-mail repetido), com o número da linha. Só os novos entram.
- CPF que o Excel guardou como número, sem o zero da frente, é corrigido sozinho.
- **Baixar modelo** gera uma planilha de exemplo com as colunas certas.
- Arquivos **.xls** (Excel antigo) não são aceitos: no Excel, use **Salvar como → Pasta de Trabalho do Excel (.xlsx)** ou **CSV**.
- Colar as linhas (**Nome;CPF;E-mail**) continua funcionando, em **Ou cole as linhas**.

Para aplicar: **GitHub → Add file → Upload files**, arraste `app.js` e `README.md` → **Commit changes**. Não precisa rodar nada no Supabase. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 17/12/2026 — editar o cadastro de um sócio

- Em **Administração → Pré-cadastro**, cada linha tem o botão **Editar**, ao lado de **Excluir**. Ele abre o cadastro para corrigir **nome, CPF, e-mail, perfil e situação**, sem precisar excluir e cadastrar de novo.
- O site confere o CPF e avisa se o CPF ou o e-mail já pertencem a outro sócio.
- Se o sócio **já criou a conta**, o CPF e o e-mail ficam travados, porque o e-mail é o login dele. O resto pode ser alterado.
- O administrador não consegue mudar o próprio perfil, para não perder o acesso por engano.

Para aplicar: **GitHub → Add file → Upload files**, arraste `app.js` e `README.md` → **Commit changes**. Não precisa rodar nada no Supabase. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 17/12/2026 — aba Reservas só com as reservas de hoje em diante

- **Administração → Reservas** passa a mostrar só as reservas de **hoje em diante**, em ordem de data e horário.
- **Jogo realizado** sai da lista no dia seguinte ao jogo.
- **Reserva cancelada** sai da lista no dia seguinte ao cancelamento.
- Nada é apagado do banco: o histórico completo continua no Supabase, em **Table Editor → reservas**, caso precise consultar algo antigo.

Para aplicar: **GitHub → Add file → Upload files**, arraste `app.js` e `README.md` → **Commit changes**. Não precisa rodar nada no Supabase. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 17/12/2026 — professor sem cadastro e bloqueio do tipo Evento

- **Aula com professor sem cadastro:** em **Administração → Bloqueios**, Tipo **Aula fixa**, o campo Professor tem a opção **Outro (escrever o nome)**. O nome digitado aparece na agenda ("Aula · Prof. Fulano"), na lista de bloqueios e no PDF.
- **Novo tipo Evento** (torneio, festa, clínica…): escolha **Evento** e escreva qual é o evento no campo que aparece. Na agenda, ele aparece em **lilás**, com o nome do evento. As reservas que caírem no horário são canceladas, com o motivo "Cancelada por bloqueio: Evento (nome do evento)", e os jogadores recebem a notificação.
- A legenda da agenda e o PDF da portaria ganharam a cor do Evento.

Para aplicar:
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro → **Run**. Nada é apagado: entram o tipo Evento e a coluna do nome do professor.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `index.html`, `supabase.sql` e `README.md` → **Commit changes**.
3. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 17/12/2026 — chuva suspende as reservas (em vez de cancelar)

- Ao fechar quadras por chuva (**Fechar Q1 e Q2 — hoje/amanhã** ou Tipo **Condição climática**), as reservas atingidas **não são mais canceladas na hora**: ficam **suspensas**.
- O sócio vê a reserva como **Suspensa**, com o aviso "Quadra fechada por chuva, entre em contato com a secretaria", na agenda, em Minhas reservas e na janela da reserva. Na administração, a aba Reservas mostra **Suspensa (chuva)**. Quem tem notificações ativadas recebe o aviso no celular.
- **Parou de chover:** remova o bloqueio (ou use **Liberar só …** na agenda, se for uma série). As reservas voltam a valer na hora, e os jogadores recebem o aviso "Quadra reaberta".
- **Continuou fechada na hora do jogo:** a reserva é cancelada automaticamente, com o motivo "Cancelada por chuva: a quadra continuou fechada na hora do jogo", e os jogadores são avisados. Quem faz isso é a rotina que roda a cada minuto (a mesma das notificações) e também o próprio site quando alguém o abre.
- Manutenção e Evento continuam cancelando as reservas na hora, como antes.

Para aplicar:
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro → **Run**. Nada é apagado.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `index.html`, `supabase.sql` e `README.md` → **Commit changes**.
3. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 17/12/2026 — aba Dúvidas e sugestões

- **Sócios** (qualquer pessoa com conta): nova aba **Dúvidas**. Escolhem **Dúvida** ou **Sugestão**, um **assunto** da lista e escrevem a mensagem (até 1.500 caracteres, no máximo 10 por dia). Em **Suas mensagens** acompanham a situação: "Aguardando resposta", **Aceita** ou **Negada**, com a resposta da administração.
- Assuntos da lista: Criar conta e entrar · Senha e acesso · Como reservar · Abertura da agenda e horários · Cancelar reserva · Duplas e convidados · Um jogo por dia · Bloqueio e situação no clube · Chuva e quadras fechadas · Horários fixos, aulas e eventos · Notificações no celular · Atalho na tela de início · Previsão do tempo · Regras de uso das quadras · Outro assunto.
- **Administração:** nova aba **Administração → Dúvidas e sugestões**. O menu mostra quantas estão sem resposta. Para responder é obrigatório marcar **Aceita** ou **Negada** e escrever a resposta. Dá para corrigir depois, em **Respondidas → Editar resposta**.
- **Notificações** (se instaladas): os administradores são avisados de cada mensagem nova, e o sócio é avisado quando recebe a resposta.
- Cada sócio só vê as próprias mensagens; a administração vê todas.

Para aplicar:
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro → **Run**. Nada é apagado: entra a tabela `mensagens`.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `index.html`, `supabase.sql` e `README.md` → **Commit changes**.
3. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 23/12/2026 — editar bloqueios

- Em **Administração → Bloqueios**, cada linha da lista **Bloqueios cadastrados** ganhou o botão **Editar**, ao lado de Remover/Encerrar.
- O formulário abre preenchido com o bloqueio. Dá para mudar tipo, professor (inclusive para um nome escrito), horário, quadras, data ou dias da semana, vigência e descrição/motivo. Depois clique em **Salvar alterações**, ou em **Cancelar edição** para desistir.
- As mesmas regras de criar valem ao editar:
  - Se a mudança atingir reservas já feitas, o site mostra a lista e só grava depois da confirmação. As reservas atingidas são canceladas e os jogadores, avisados.
  - Não deixa sobrepor dois horários fixos ou aulas na mesma quadra e horário.
- Datas já liberadas (por exemplo, "Cancelar só ter 15/12") continuam liberadas.
- **Chuva:** ao encurtar ou tirar uma quadra do fechamento, as reservas que saíram voltam a valer e os jogadores recebem "Quadra reaberta". Ao aumentar, as reservas que entraram ficam suspensas e os jogadores são avisados. Quem já estava suspenso não recebe aviso repetido.

Para aplicar:
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro e clique em **Run**. Nada é apagado: entra a função `editar_bloqueio`.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `supabase.sql` e `README.md` e clique em **Commit changes**.
3. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 28/12/2026 — segurança e regras (convidado com CPF, horários para todos, perfil Quadrista)

**1. Convidado precisa de CPF válido**
- Ao escolher "+ Convidado (não sócio)", além do nome completo, o CPF do convidado agora é obrigatório e conferido (dígitos verificadores). O telefone continua opcional.
- O banco também confere. Ele recusa CPF vazio, inválido, repetido na mesma reserva ou que pertença a um sócio cadastrado (nesse caso, o sócio deve ser escolhido na lista).
- **Um jogo em aberto por dia também para o convidado:** com o mesmo CPF em outra reserva ativa e ainda não terminada no mesmo dia, o site recusa ("Este convidado já tem jogo em aberto neste dia"). Depois que o jogo termina, ou se a reserva for cancelada, ele pode ser marcado de novo.
- O CPF fica numa tabela separada (`reserva_convidados`), que **só a administração lê**. Na agenda, a administração vê o CPF ao tocar na reserva. Os sócios continuam vendo só o nome.

**2. Horários de marcação valem para todos, inclusive a administração**
- Ninguém reserva antes da abertura da agenda: hoje, e os outros dias às 8h do dia anterior (sábado, domingo e segunda na sexta).
- Na agenda, um dia ainda fechado mostra o aviso também para a administração. Tocar num horário desse dia leva a **Administração → Bloqueios**.
- A única forma de ocupar um horário com antecedência é um **bloqueio criado na aba Bloqueios** (horário fixo, aula, evento, manutenção ou chuva), em qualquer data.

**3. Novo perfil: Quadrista** (responsável pela manutenção das quadras)
- Escolha "Quadrista" no pré-cadastro, ou em **Editar** num cadastro existente. A pessoa cria a conta normalmente, com CPF e e-mail.
- O quadrista não faz reservas e não aparece como parceiro.
- **Bloqueio direto pela agenda**, para quadrista, professor e administração:
  - Tocar num horário livre (ou, para a administração, em **Manutenção ou chuva**) ou numa reserva abre "Bloquear quadra".
  - O diálogo tem **Chuva / clima** ou **Manutenção**, as quadras (já vem marcada a que foi tocada), o horário (com o atalho "Até o fim do dia") e o motivo.
  - Chuva suspende as reservas atingidas. Manutenção mostra a lista das reservas atingidas e as cancela depois da confirmação.
- Pela agenda só dá para bloquear dias com a agenda aberta (hoje e os dias já liberados), e só um dia por vez. Bloqueios antecipados, semanais, aulas, horários fixos e eventos continuam exclusivos da administração, na aba Bloqueios.
- **Reabrir:** ao tocar no bloqueio de chuva ou manutenção (ou numa reserva suspensa), aparece **Reabrir quadra / Remover bloqueio**. As reservas suspensas voltam a valer, com aviso aos jogadores.
- Na aba **Minhas reservas**, o quadrista vê **Quadras fechadas**: os fechamentos de manutenção e chuva de hoje em diante.

**Para aplicar (nesta ordem):**
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro e clique em **Run**. Deve aparecer "Success". Nada é apagado: o perfil Quadrista e a tabela `reserva_convidados` são adicionados, e as funções de reserva e bloqueio, atualizadas.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `supabase.sql` e `README.md` e clique em **Commit changes**.
3. Espere cerca de 1 minuto (o Vercel publica sozinho), abra o site e aperte **Ctrl+F5**. No celular, feche e abra o atalho de novo.
4. Em **Administração → Pré-cadastro**, cadastre o quadrista com perfil **Quadrista**, ou troque o perfil de alguém já cadastrado em **Editar**.

### Ajuste de 28/12/2026 — cancelamento pelo sócio até 2h antes do jogo

- O titular cancela pelo site até **2h antes** do jogo. Para um jogo às 19:00, o prazo é 17:00. Em **Minhas reservas** aparece "cancelar até 17:00".
- Depois do prazo, o botão Cancelar some e aparece o aviso: "O prazo para cancelar pelo site terminou às 17:00 (2h antes do jogo). Para cancelar, entre em contato com a secretaria do clube." O banco também recusa o cancelamento.
- A **administração** continua podendo cancelar até a hora do jogo (por exemplo, quando o sócio liga para a secretaria).
- O prazo fica na coluna `cancel_antes_min` da tabela `configuracoes` (120 = 2h). Para mudar, basta trocar esse número no Supabase, em Table Editor → configuracoes.

Para aplicar:
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro e clique em **Run**.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `supabase.sql` e `README.md` e clique em **Commit changes**.
3. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.

### Ajuste de 29/12/2026 — feriados abrem a agenda na véspera

- **Regra:** cada dia abre às 8h do último **dia útil** antes dele (dia útil = não é sábado, domingo nem feriado). Na prática:
  - dia comum: abre no dia anterior;
  - sábado, domingo e segunda: abrem juntos na sexta (como antes);
  - **feriado na sexta** (ex.: 01/01/2027): a quinta abre sex, sáb, dom e seg;
  - **feriado na segunda:** a sexta abre sáb, dom, seg e ter;
  - **feriado no meio da semana** (ex.: quarta): a terça abre qua e qui.
- **Cadastro:** em **Administração → Regras e grade → Feriados**.
  - **Adicionar feriado:** data e nome, um por vez.
  - **Já vêm cadastrados os 15 feriados de 2027** (o SQL inclui, se 2027 ainda não tiver nenhum): os 10 nacionais, Carnaval (seg 08/02 e ter 09/02), Navegantes (02/02), Corpus Christi (27/05) e Revolução Farroupilha (20/09).
  - **Adicionar os feriados de 2028** (e dos anos seguintes): o mesmo conjunto, com as datas móveis calculadas (Carnaval, Sexta-feira Santa e Corpus Christi). Os que já estiverem na lista não são repetidos.
  - Algum que o clube não adote? Basta clicar em **Remover**.
  - A lista mostra, para cada feriado, **quando a agenda abre**. **Remover** desfaz.
- **Na agenda:** as abas mostram "· feriado", e o dia do feriado traz um aviso com o nome.
- **Impressão:** a impressão antecipada já sugere "Feriado e fim de semana" quando há feriado próximo.
- **Segurança:** o banco aplica a mesma regra. Ninguém reserva antes da abertura, nem a administração. Só a administração cadastra feriados; todos podem vê-los.

Para aplicar:
1. **Supabase → SQL Editor → New query:** cole o `supabase.sql` inteiro e clique em **Run**. Isso cria a tabela `feriados` e atualiza a regra de abertura.
2. **GitHub → Add file → Upload files:** arraste `app.js`, `supabase.sql` e `README.md` e clique em **Commit changes**.
3. Depois de cerca de 1 minuto, abra o site e aperte **Ctrl+F5**.
4. Rode o SQL **antes de quinta, 31/12, às 8h**, para que o feriado de 01/01 já abra junto com o fim de semana. Os feriados de 2027 entram com ele. Confira a lista em **Administração → Regras e grade → Feriados**.

## Como atualizar o site no futuro

1. No GitHub, abra o repositório → clique no arquivo → ícone do **lápis** (✏️) para editar, ou **Add file → Upload files** para trocar o arquivo inteiro.
2. Clique em **Commit changes**.
3. A Vercel publica a nova versão sozinha em ~30 segundos.

Para mudar uma **regra numérica** (horário de liberação, reservas por dia, dias do bloqueio), não precisa mexer em arquivo nenhum: use **Administração → Regras e grade**, direto no site.

## Situações do dia a dia

| Situação | O que fazer |
|---|---|
| **Sócio esqueceu a senha** | No Supabase: **Authentication → Users**, ache o e-mail → **⋯ → Delete user**. O pré-cadastro e as reservas dele **continuam**. Depois ele faz **Criar conta** de novo com o mesmo CPF e o mesmo e-mail. |
| **Errou nome, CPF ou e-mail no pré-cadastro** | **Administração → Pré-cadastro → Editar**, na linha do sócio. Se ele ainda não criou a conta, dá para corrigir tudo. |
| **Sócio mudou de e-mail** | Se ele **já criou a conta**: no Supabase, **Table Editor → socios**, corrija o e-mail na linha dele; depois apague o usuário em **Authentication → Users** e ele cria a conta de novo com o e-mail novo. |
| **Sócio ficou adimplente** | **Administração → Pré-cadastro** → botão da situação financeira. |
| **Bloquear um sócio por 7 dias** | **Administração → Pré-cadastro** → na linha dele, **Bloquear 7 dias** (ao lado da situação) e escreva o motivo, que aparece para o sócio. O prazo muda em **Regras e grade**. |
| **Desbloquear antes do prazo** | **Administração → Pré-cadastro → Desbloquear**. |
| **Marcar o jogo para outro sócio** | Na **Agenda**, clique no horário livre → **Reservar** e escolha o sócio no campo **Titular**. Vale também para quem ainda não criou conta. |
| **Horário fixo (grupos e vagas garantidas)** | **Administração → Bloqueios** → tipo **Horário fixo de sócios**: escolha as quadras, o horário, os dias da semana e escreva a **descrição** que aparece na agenda (ex.: *Quinto Set*). Pode deixar sem data de término. Se cada quadra tem um horário diferente, crie um horário fixo para cada quadra. Não precisa marcar no dia anterior. |
| **Aulas dos professores** | **Administração → Bloqueios** → tipo **Aula fixa (professor)**, com os dias da semana. |
| **Cancelar um horário fixo ou aula só num dia** | Na agenda, vá até o dia (campo *Outra data*), clique no horário e use **Cancelar só …** / **Liberar só …**. O horário fica livre para reservas naquele dia. |
| **Encerrar um horário fixo** | **Administração → Bloqueios → Encerrar**, ou clique nele na agenda → **Encerrar horário fixo**. |
| **Agenda do fim de semana para a portaria** | Na sexta, em **Agenda → Imprimir fim de semana / antecipado**: sai um PDF com sábado e domingo (uma página por dia). Para feriados, use **Outro período**. Reservas feitas depois da impressão não aparecem no papel; cada página sai com esse aviso. |
| **Chuva** | **Administração → Bloqueios → Fechar Q1 e Q2 — hoje** (ou **amanhã**). O site mostra quais reservas serão canceladas antes de confirmar. |
| **Ver todos os dados** | No Supabase, **Table Editor**: tabelas `socios`, `reservas`, `bloqueios`… |

### Quer "Esqueci a senha" por e-mail?

Isso exige um serviço de e-mail próprio, porque o do Supabase grátis não entrega para sócios. Se um dia quiser:

1. Crie uma conta grátis no **Resend** (resend.com) ou no **Brevo**.
2. No Supabase, vá em **Authentication → Emails → SMTP Settings** e preencha os dados do serviço.
3. No `config.js`, troque `recuperarSenhaPorEmail: false` por `true`.

## Problemas comuns

| Aparece no site | Causa provável |
|---|---|
| "O site ainda não está ligado ao banco de dados" | O `config.js` ainda tem `COLE_AQUI`. Refaça o passo 4 e suba o arquivo de novo no GitHub. |
| "CPF e e-mail não conferem…" | O CPF ou o e-mail não batem com o pré-cadastro. Confira os números e se o e-mail tem letra diferente. |
| "CPF inválido" | Algum dígito foi digitado errado (o site confere os dígitos verificadores). |
| "Confirme o seu e-mail…" | O *Confirm email* do passo 3 ainda está ligado. |
| "Muitas tentativas em pouco tempo" | Limite do Supabase. Espere uns minutos. |
| A agenda não carrega / "Sem conexão" | O URL ou a chave no `config.js` estão errados, ou o projeto Supabase está pausado. Abra o painel do Supabase e clique em **Restore**. |
| Erro ao rodar o `supabase.sql` | Copie o arquivo **inteiro** de novo e rode numa query nova. |

## Segurança, em uma frase

As regras ficam **no banco** (Supabase), e não só na tela. Mesmo quem tentar "burlar" o site não consegue:

- reservar sem login;
- reservar em sequência;
- reservar em nome de outro sócio;
- cancelar a reserva de outra pessoa;
- ler o CPF e o e-mail dos outros sócios (só a administração e o próprio sócio veem).
