"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  audienceNames,
  type AudienceOption,
  type GameBrief,
  type PlayerOption
} from "@/modules/projects/domain/game-brief";
import {
  gameVisualStyleOptions,
  isGameVisualStyle,
  type GameVisualStyle
} from "@/modules/projects/domain/game-style";
import { type ProjectLanguage } from "@/modules/projects/domain/project";

import { retuneGameConceptAction } from "./ai-actions";

const playerOptions: PlayerOption[] = ["1–2", "2–4", "3–6", "6+"];
const audienceOptions: Array<{ id: AudienceOption; icon: string }> = [
  { id: "family", icon: "♥" },
  { id: "friends", icon: "☻" },
  { id: "colleagues", icon: "◫" },
  { id: "humor", icon: "☼" },
  { id: "adults", icon: "✦" }
];

const errorMessages = {
  aiFailed:
    "AI пока не смог пересобрать концепцию. Исходная версия сохранена — попробуйте ещё раз.",
  aiKey: "AI-провайдер отклонил ключ: его нужно перевыпустить и обновить в Vercel.",
  aiLimit: "У выбранного AI временно закончился лимит. Попробуйте позже или смените провайдера.",
  aiModerated:
    "Идею нужно описать как безопасную оригинальную игру — затем можно повторить попытку.",
  aiQuota: "На сегодня исчерпан лимит AI для бета-версии. Исходная версия не изменена.",
  aiSetup: "AI временно не настроен. Проверьте AI_PROVIDER, AI_API_KEY и AI_MODEL в Vercel."
} as const;

function initialStyle(value: string | null): GameVisualStyle {
  return value && isGameVisualStyle(value) ? value : "classic";
}

export function GameConceptTuner({
  projectId,
  style: initialProjectStyle,
  language: initialLanguage,
  brief
}: {
  projectId: string;
  style: string | null;
  language: ProjectLanguage;
  brief: GameBrief | null;
}) {
  const router = useRouter();
  const [style, setStyle] = useState<GameVisualStyle>(() => initialStyle(initialProjectStyle));
  const [players, setPlayers] = useState<PlayerOption>(brief?.players ?? "2–4");
  const [audience, setAudience] = useState<AudienceOption>(brief?.audience ?? "family");
  const [language, setLanguage] = useState<ProjectLanguage>(initialLanguage);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function applyConcept() {
    setError(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("projectId", projectId);
      formData.set("style", style);
      formData.set("players", players);
      formData.set("audience", audience);
      formData.set("language", language);

      try {
        const result = await retuneGameConceptAction(formData);

        if (result.status === "error") {
          setError(errorMessages[result.notice]);
          return;
        }

        router.refresh();
      } catch {
        setError("Соединение с AI прервалось. Исходная версия игры не изменена.");
      }
    });
  }

  return (
    <section className="game-concept-tuner" aria-label="Настройки концепции игры">
      <div className="game-concept-tuner-intro">
        <div>
          <span>БЫСТРАЯ ПЕРЕСБОРКА</span>
          <h2>Меняйте стиль всей игры в один шаг</h2>
        </div>
        <p>
          AI создаст новую версию: тексты, валюту, карточки и общий визуальный пакет. Текущая версия
          останется в истории.
        </p>
      </div>

      <div className="game-concept-tuner-grid">
        <fieldset>
          <legend>Стиль оформления</legend>
          <div className="concept-style-options">
            {gameVisualStyleOptions.map((option) => (
              <button
                aria-pressed={style === option.id}
                className={style === option.id ? "concept-style-active" : ""}
                key={option.id}
                onClick={() => setStyle(option.id)}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className={`concept-style-swatch style-swatch-${option.id}`}
                >
                  {option.icon}
                </span>
                {option.title}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="concept-compact-settings">
          <fieldset>
            <legend>Игроки</legend>
            <div className="concept-pill-options">
              {playerOptions.map((option) => (
                <button
                  aria-pressed={players === option}
                  className={players === option ? "concept-pill-active" : ""}
                  key={option}
                  onClick={() => setPlayers(option)}
                  type="button"
                >
                  {option}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Настроение</legend>
            <div className="concept-audience-options">
              {audienceOptions.map((option) => (
                <button
                  aria-pressed={audience === option.id}
                  className={audience === option.id ? "concept-audience-active" : ""}
                  key={option.id}
                  onClick={() => setAudience(option.id)}
                  type="button"
                >
                  <span aria-hidden="true">{option.icon}</span>
                  {audienceNames[option.id]}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="concept-language-select">
            Язык материалов
            <select
              onChange={(event) => setLanguage(event.target.value as ProjectLanguage)}
              value={language}
            >
              <option value="ru">Русский</option>
              <option value="kk">Қазақша</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
      </div>

      {audience === "adults" ? (
        <p className="concept-safety-note">
          18+ задаёт взрослый юмор и тон без откровенного контента.
        </p>
      ) : null}
      {error ? (
        <p className="concept-tuner-error" role="alert">
          {error}
        </p>
      ) : null}
      <footer className="game-concept-tuner-footer">
        <small>После подтверждения начнётся новая версия и обновление визуалов.</small>
        <button disabled={isPending} onClick={applyConcept} type="button">
          <span aria-hidden="true">✦</span>
          {isPending ? "AI пересобирает игру…" : "Обновить всю игру"}
        </button>
      </footer>
    </section>
  );
}
