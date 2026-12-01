import type { Messages } from "../../translate";

export const support: Messages["support"] = {
  title: "Soporte",
  subtitle:
    "¿Dudas o problemas? Chatea con nuestro equipo: respondemos aquí mismo.",
  newRequest: "Nueva solicitud",
  yourRequests: "Tus solicitudes",
  noRequests: "Todavía no has contactado a soporte.",
  selectRequest: "Elige una solicitud para ver la conversación.",
  back: "Volver a tus solicitudes",
  teamName: "Soporte de Creator Hub",
  you: "Tú",
  greeting: "¡Hola, {name}! ¿Cómo podemos ayudarte?",
  greetingAnonymous: "¡Hola! ¿Cómo podemos ayudarte?",
  chooseCategory: "Elige el tema de tu consulta:",
  categories: {
    PLATFORM_USAGE: {
      label: "Consultas sobre el uso de la plataforma",
      description: "Cómo funcionan las herramientas, funciones o tu cuenta",
    },
    PAYMENTS_CREDITS: {
      label: "Problemas de pagos y créditos",
      description: "Compras, créditos, planes y facturación",
    },
    TECHNICAL_ISSUE: {
      label: "Errores o problemas técnicos de la plataforma",
      description: "Errores, cierres inesperados o algo que no funciona",
    },
  },
  categoryPicked:
    "Entendido. Cuéntanos qué sucede y una persona de nuestro equipo te responderá en este chat.",
  changeCategory: "Cambiar tema",
  statuses: {
    OPEN: "Esperando a un agente",
    IN_PROGRESS: "En curso",
    CLOSED: "Cerrada",
  },
  statusNotes: {
    OPEN: "Tu solicitud está en la cola. Verás la respuesta aquí en cuanto un agente conteste.",
    IN_PROGRESS: "Un agente te está ayudando.",
    CLOSED:
      "Esta solicitud está cerrada. Crea una nueva si necesitas más ayuda.",
  },
  composer: {
    label: "Mensaje",
    placeholder: "Escribe tu mensaje…",
    firstPlaceholder: "Describe tu consulta o problema…",
    send: "Enviar",
    sending: "Enviando…",
    hint: "Enter para enviar · Shift+Enter para una nueva línea",
    remaining_one: "Queda {count} carácter",
    remaining_other: "Quedan {count} caracteres",
  },
  messages_one: "{count} mensaje",
  messages_other: "{count} mensajes",
  errors: {
    tooManyOpen:
      "Ya tienes {max} solicitudes abiertas. Continúa en una de ellas.",
    closed:
      "Esta solicitud está cerrada. Crea una nueva para seguir conversando.",
  },
  toasts: {
    created: "Solicitud {id} enviada. Te responderemos en este chat.",
    createFailed: "No pudimos enviar tu solicitud. Inténtalo de nuevo.",
    sendFailed: "Tu mensaje no se envió. Inténtalo de nuevo.",
    loadFailed: "No pudimos cargar tus solicitudes de soporte.",
    newReply: "Nueva respuesta de soporte en {id}",
    closed: "Soporte cerró la solicitud {id}",
    open: "Abrir",
  },
};
