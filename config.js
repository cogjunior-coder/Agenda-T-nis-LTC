// Configuração do Supabase — Reserva de Quadras de Tênis LTC
// Preencha com os dados do SEU projeto (Supabase → Project Settings → API Keys, ou botão "Connect"):
//   supabaseUrl     = Project URL (ex.: https://abcdefghijkl.supabase.co)
//   supabaseAnonKey = chave "publishable" (sb_publishable_...) ou "anon".
//                     Ela é pública por definição: a segurança vem das regras do supabase.sql.
// NUNCA coloque aqui a chave "secret" / "service_role".
window.LTC_CONFIG = {
  supabaseUrl: 'https://fwgmktebmzrdtjfgcpqf.supabase.co',
  supabaseAnonKey: 'sb_publishable_mWJx_vV_UKPVqTYN-kWz1w_M9XGtpsg',
  // Deixe false enquanto o Supabase não tiver um servidor de e-mail próprio (SMTP).
  // Com false, "Esqueci a senha" orienta o sócio a procurar a administração.
  recuperarSenhaPorEmail: false,
  // Notificações no celular: true mostra o botão "Ativar notificações" aos sócios.
  // Só deixe true com a instalação concluída (README → Notificações no celular).
  notificacoes: true
};
