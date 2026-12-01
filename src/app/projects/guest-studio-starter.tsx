"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { startGuestSessionAction } from "./actions";

export function GuestStudioStarter() {
  const router = useRouter();
  const startedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const openGuestStudio = useCallback(() => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await startGuestSessionAction();

        if (result.status === "error") {
          setError(result.message);
          return;
        }

        router.refresh();
      } catch {
        setError("Не удалось открыть гостевую студию. Проверьте соединение и повторите попытку.");
      }
    });
  }, [router, startTransition]);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }

    startedRef.current = true;
    openGuestStudio();
  }, [openGuestStudio]);

  return (
    <main className="guest-studio-page">
      <section className="guest-studio-card" aria-live="polite">
        <span aria-hidden="true" className="guest-studio-mark">
          ✦
        </span>
        <p className="section-kicker">MYBOARD.AI</p>
        <h1>{error ? "Не удалось открыть студию" : "Открываем вашу игровую студию"}</h1>
        <p>
          {error
            ? error
            : "Создаём личное гостевое пространство для идей, визуалов и готовых файлов для печати."}
        </p>
        {error ? (
          <button
            className="marketing-primary-cta"
            disabled={isPending}
            onClick={openGuestStudio}
            type="button"
          >
            {isPending ? "Открываем студию…" : "Повторить"}
          </button>
        ) : (
          <span aria-label="Загрузка" className="guest-studio-loader" role="status" />
        )}
        <small>Регистрация не нужна. Проекты сохраняются в этом браузере.</small>
      </section>
    </main>
  );
}
