# Reserva de Quadras — Lindóia Tênis Clube

Site de marcação das quadras do LTC, publicado com **GitHub + Supabase + Vercel** (a mesma receita do Ranking).

| Peça | Para que serve |
|---|---|
| **Supabase** | Banco de dados e login dos sócios. Também guarda todas as regras: janela das 8h, nada de reservas em sequência, check-in, penalidade e adimplência. |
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
- [ ] A agenda de amanhã só libera a partir das 8h.
- [ ] O botão **Imprimir agenda (PDF)** baixa o PDF em A4 paisagem.
- [ ] O quadro **Tempo em Porto Alegre** mostra os 7 dias.
- [ ] Abrir o site em dois celulares: uma reserva feita num aparece no outro em segundos.

---

## Atalho na tela de início do celular

O site tem ícone próprio (logo do LTC no fundo branco) e abre como um aplicativo:
- **iPhone (Safari):** abra o site → botão **Compartilhar** (quadrado com a seta) → **Adicionar à Tela de Início** → **Adicionar**.
- **Android (Chrome):** abra o site → menu **⋮** → **Adicionar à tela inicial** (ou **Instalar app**).

## Como atualizar o site no futuro

1. No GitHub, abra o repositório → clique no arquivo → ícone do **lápis** (✏️) para editar, ou **Add file → Upload files** para trocar o arquivo inteiro.
2. Clique em **Commit changes**.
3. A Vercel publica a nova versão sozinha em ~30 segundos.

Para mudar uma **regra numérica** (horário de liberação, prazo de check-in, dias de bloqueio, antecedência do cancelamento), não precisa mexer em arquivo nenhum: use **Administração → Regras e grade**, direto no site.

## Situações do dia a dia

| Situação | O que fazer |
|---|---|
| **Sócio esqueceu a senha** | No Supabase: **Authentication → Users**, ache o e-mail → **⋯ → Delete user**. O pré-cadastro e as reservas dele **continuam**. Depois ele faz **Criar conta** de novo com o mesmo CPF e o mesmo e-mail. |
| **Sócio mudou de e-mail** | No Supabase, **Table Editor → socios**, corrija o e-mail na linha dele; depois apague o usuário em **Authentication → Users** e ele cria a conta de novo com o e-mail novo. |
| **Sócio ficou adimplente** | **Administração → Pré-cadastro** → botão da situação financeira. |
| **Sócio bloqueado por falta de check-in** apresentou comprovação | **Administração → Pré-cadastro → Desbloquear**, e escreva o motivo. |
| **Horário fixo (grupos e vagas garantidas)** | **Administração → Bloqueios** → tipo **Horário fixo de sócios**: escolha as quadras, o horário, os dias da semana e escreva a **descrição** que aparece na agenda (ex.: *Quinto Set*). Pode deixar sem data de término. Se cada quadra tem um horário diferente, crie um horário fixo para cada quadra. Não precisa marcar nem fazer check-in. |
| **Aulas dos professores** | **Administração → Bloqueios** → tipo **Aula fixa (professor)**, com os dias da semana. Também sem check-in. |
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
