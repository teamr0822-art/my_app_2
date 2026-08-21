"use client";

import { useCallback, useRef, useState } from "react";

export type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type ExtraPayload = {
  spotId?: string;
  mode?: "spot" | "companion";
  nearby?: { name: string; grounding: string }[];
};

let idc = 0;
const nextId = () => `m${Date.now()}_${idc++}`;

export function useGuideChat(extra: ExtraPayload) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streaming, setStreaming] = useState(false);
  const extraRef = useRef(extra);
  extraRef.current = extra;

  // keep a ref of messages for send() closure
  const messagesRef = useRef<ChatMsg[]>([]);
  messagesRef.current = messages;

  const reset = useCallback((seed?: ChatMsg[]) => {
    setMessages(seed ?? []);
  }, []);

  const pushAssistant = useCallback((content: string) => {
    setMessages((m) => [...m, { id: nextId(), role: "assistant", content }]);
  }, []);

  const send = useCallback(
    async (text: string, onComplete?: (full: string) => void): Promise<string> => {
      const clean = text.trim();
      if (!clean) return "";

      const userMsg: ChatMsg = { id: nextId(), role: "user", content: clean };
      const history = [...messagesRef.current, userMsg];
      setMessages(history);
      setStreaming(true);

      const assistantId = nextId();
      setMessages((m) => [...m, { id: assistantId, role: "assistant", content: "" }]);

      let full = "";
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: history.map((m) => ({ role: m.role, content: m.content })),
            ...extraRef.current,
          }),
        });
        if (!res.ok || !res.body) throw new Error("chat failed");

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          full += decoder.decode(value, { stream: true });
          setMessages((m) =>
            m.map((msg) => (msg.id === assistantId ? { ...msg, content: full } : msg)),
          );
        }
      } catch {
        full = "申し訳ありません。うまく応答できませんでした。もう一度お試しください。";
        setMessages((m) =>
          m.map((msg) => (msg.id === assistantId ? { ...msg, content: full } : msg)),
        );
      } finally {
        setStreaming(false);
      }
      onComplete?.(full);
      return full;
    },
    [],
  );

  return { messages, streaming, send, reset, pushAssistant, setMessages };
}
