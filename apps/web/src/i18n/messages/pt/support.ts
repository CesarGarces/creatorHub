import type { Messages } from "../../translate";

export const support: Messages["support"] = {
  title: "Suporte",
  subtitle:
    "Dúvidas ou problemas? Converse com a nossa equipe — respondemos aqui mesmo.",
  newRequest: "Nova solicitação",
  yourRequests: "Suas solicitações",
  noRequests: "Você ainda não entrou em contato com o suporte.",
  selectRequest: "Escolha uma solicitação para ver a conversa.",
  back: "Voltar para suas solicitações",
  teamName: "Suporte Creator Hub",
  you: "Você",
  greeting: "Olá, {name}! Como podemos ajudar?",
  greetingAnonymous: "Olá! Como podemos ajudar?",
  chooseCategory: "Escolha o assunto da sua dúvida:",
  categories: {
    PLATFORM_USAGE: {
      label: "Dúvidas sobre o uso da plataforma",
      description: "Como funcionam as ferramentas, os recursos ou a sua conta",
    },
    PAYMENTS_CREDITS: {
      label: "Problemas com pagamentos e créditos",
      description: "Compras, créditos, planos e cobrança",
    },
    TECHNICAL_ISSUE: {
      label: "Erros ou problemas técnicos da plataforma",
      description: "Erros, travamentos ou algo que não funciona",
    },
  },
  categoryPicked:
    "Entendido. Conte o que está acontecendo e alguém da nossa equipe vai responder neste chat.",
  changeCategory: "Mudar assunto",
  statuses: {
    OPEN: "Aguardando um agente",
    IN_PROGRESS: "Em andamento",
    CLOSED: "Encerrada",
  },
  statusNotes: {
    OPEN: "Sua solicitação está na fila. Você verá a resposta aqui assim que um agente responder.",
    IN_PROGRESS: "Um agente está ajudando você.",
    CLOSED:
      "Esta solicitação foi encerrada. Crie uma nova se precisar de mais ajuda.",
  },
  composer: {
    label: "Mensagem",
    placeholder: "Escreva sua mensagem…",
    firstPlaceholder: "Descreva sua dúvida ou problema…",
    send: "Enviar",
    sending: "Enviando…",
    hint: "Enter para enviar · Shift+Enter para nova linha",
    remaining_one: "Resta {count} caractere",
    remaining_other: "Restam {count} caracteres",
  },
  messages_one: "{count} mensagem",
  messages_other: "{count} mensagens",
  errors: {
    tooManyOpen:
      "Você já tem {max} solicitações abertas. Continue em uma delas.",
    closed:
      "Esta solicitação está encerrada. Crie uma nova para continuar a conversa.",
  },
  toasts: {
    created: "Solicitação {id} enviada. Responderemos neste chat.",
    createFailed: "Não conseguimos enviar sua solicitação. Tente novamente.",
    sendFailed: "Sua mensagem não foi enviada. Tente novamente.",
    loadFailed: "Não conseguimos carregar suas solicitações de suporte.",
    newReply: "Nova resposta do suporte em {id}",
    closed: "O suporte encerrou a solicitação {id}",
    open: "Abrir",
  },
};
