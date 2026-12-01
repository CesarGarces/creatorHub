"use client";

import { useEffect, useRef, useState } from "react";
import {
  SUPPORT_WS_EVENTS,
  type SupportMessageCreatedEvent,
  type SupportTicketCreatedEvent,
  type SupportTicketUpdatedEvent,
} from "@creator-hub/shared-types";
import { getAdminSocket } from "@/lib/socket";

export interface SupportEventHandlers {
  onTicketCreated?: (event: SupportTicketCreatedEvent) => void;
  onMessage?: (event: SupportMessageCreatedEvent) => void;
  onTicketUpdated?: (event: SupportTicketUpdatedEvent) => void;
}

/**
 * Live support events for the admin panel. Handlers are read through a ref
 * (inline callbacks don't re-subscribe), and only this hook's listeners are
 * removed on unmount. Returns whether the socket is connected ("Live").
 */
export function useSupportEvents(handlers: SupportEventHandlers): boolean {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = getAdminSocket();
    if (!socket) return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- socket.io listener signature
    type Listener = (...args: any[]) => void;
    const listeners: Array<[string, Listener]> = [
      [
        SUPPORT_WS_EVENTS.ticketCreated,
        (e: SupportTicketCreatedEvent) =>
          handlersRef.current.onTicketCreated?.(e),
      ],
      [
        SUPPORT_WS_EVENTS.message,
        (e: SupportMessageCreatedEvent) => handlersRef.current.onMessage?.(e),
      ],
      [
        SUPPORT_WS_EVENTS.ticketUpdated,
        (e: SupportTicketUpdatedEvent) =>
          handlersRef.current.onTicketUpdated?.(e),
      ],
      ["connect", () => setConnected(true)],
      ["disconnect", () => setConnected(false)],
    ];
    for (const [event, fn] of listeners) socket.on(event, fn);
    setConnected(socket.connected);
    if (!socket.connected) socket.connect();

    return () => {
      for (const [event, fn] of listeners) socket.off(event, fn);
    };
  }, []);

  return connected;
}
