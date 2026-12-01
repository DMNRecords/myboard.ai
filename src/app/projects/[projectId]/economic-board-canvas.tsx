"use client";

import { useMemo, useRef, useState, useTransition, type FormEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";

import type {
  GameAsset,
  GameBoardSpace,
  GameCard,
  GameDeck
} from "@/modules/game-design/domain/game-design";

import { updateGameCardAction } from "./actions";
import { generateCardVisualAction } from "./asset-actions";

type BoardCanvasProps = {
  projectId: string;
  title: string;
  concept: string;
  cells: GameBoardSpace[];
  decks: GameDeck[];
  economy?: { currencyName: string; symbol: string } | undefined;
  assets: GameAsset[];
};

const kindLabels: Record<GameBoardSpace["kind"], string> = {
  start: "Старт",
  property: "Локация",
  route: "Маршрут",
  utility: "Служба",
  event: "Карточка",
  fee: "Сбор",
  rest: "Отдых",
  inspection: "Инспекция",
  tax: "Сбор",
  goal: "Цель"
};

function cellPosition(index: number, total: number) {
  const perSide = Math.ceil(total / 4);
  const side = Math.floor(index / perSide);
  const offset = index % perSide;

  if (side === 0) return { column: offset + 1, row: 1 };
  if (side === 1) return { column: 11, row: offset + 2 };
  if (side === 2) return { column: 10 - offset, row: 11 };
  return { column: 1, row: 10 - offset };
}

function getBoardArt(assets: GameAsset[]): string | undefined {
  return (
    assets.find((asset) => asset.kind === "board")?.url ??
    assets.find((asset) => /AI:\s*board/i.test(asset.title))?.url
  );
}

function getCardArt(assets: GameAsset[], cardId: string): string | undefined {
  return assets.find((asset) => asset.kind === "cards" && asset.componentId === cardId)?.url;
}

const imageErrorMessages = {
  imageFailed: "Не удалось создать иллюстрацию. Попробуйте немного позже.",
  imageKey: "Провайдер изображений отклонил ключ. Обновите IMAGE_API_KEY в Vercel.",
  imageLimit: "Провайдер изображений временно ограничил запросы. Попробуйте позже.",
  imageModerated: "Текст карточки не подходит для генерации иллюстрации.",
  imageQuota: "На сегодня исчерпан лимит генерации визуалов для бета-версии.",
  imageSetup: "Генерация изображений пока не настроена в Vercel.",
  imageSetupAccount: "Не найден ID аккаунта Cloudflare для генерации изображений.",
  imageSetupKey: "Не найден IMAGE_API_KEY для генерации изображений.",
  imageSetupModel: "Не найдена модель генерации изображений.",
  imageSetupProvider: "IMAGE_PROVIDER должен быть cloudflare или openai."
} as const;

export function EconomicBoardCanvas({
  projectId,
  title,
  concept,
  cells,
  decks,
  economy,
  assets
}: BoardCanvasProps) {
  const router = useRouter();
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [isPerspective, setIsPerspective] = useState(true);
  const [selectedCellIndex, setSelectedCellIndex] = useState(0);
  const [selectedCard, setSelectedCard] = useState<GameCard | null>(null);
  const [editingCard, setEditingCard] = useState<GameCard | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftText, setDraftText] = useState("");
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();
  const [artMessage, setArtMessage] = useState<string | null>(null);
  const [isRegenerating, startRegeneration] = useTransition();
  const dragStart = useRef<{ x: number; rotation: number } | null>(null);
  const boardArt = useMemo(() => getBoardArt(assets), [assets]);
  const selectedCell = cells[selectedCellIndex] ?? cells[0];

  function openCardEditor(card: GameCard) {
    setSelectedCard(card);
    setEditingCard(card);
    setDraftTitle(card.title);
    setDraftText(card.text);
    setSaveMessage(null);
  }

  function regenerateCardArt(card: GameCard) {
    setArtMessage(null);
    startRegeneration(async () => {
      const formData = new FormData();
      formData.set("projectId", projectId);
      formData.set("cardId", card.id);

      try {
        const result = await generateCardVisualAction(formData);

        if (result.status === "error") {
          setArtMessage(imageErrorMessages[result.notice]);
          return;
        }

        setArtMessage("Новая иллюстрация создана и сохранена как новая версия игры.");
        router.refresh();
      } catch {
        setArtMessage("Соединение с генератором изображений прервалось. Попробуйте ещё раз.");
      }
    });
  }

  function closeCardEditor() {
    setEditingCard(null);
    setSaveMessage(null);
  }

  function handleBoardPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    dragStart.current = { x: event.clientX, rotation };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleBoardPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart.current) return;

    setRotation(dragStart.current.rotation + (event.clientX - dragStart.current.x) * 0.24);
  }

  function stopBoardDrag(event: PointerEvent<HTMLDivElement>) {
    dragStart.current = null;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function saveCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editingCard) return;

    setSaveMessage(null);
    startSaving(async () => {
      const formData = new FormData();
      formData.set("projectId", projectId);
      formData.set("cardId", editingCard.id);
      formData.set("title", draftTitle);
      formData.set("text", draftText);

      const result = await updateGameCardAction(formData);

      if (result.status === "error") {
        setSaveMessage("Не удалось сохранить эту карточку. Проверьте текст и попробуйте ещё раз.");
        return;
      }

      const updatedCard = { ...editingCard, title: draftTitle.trim(), text: draftText.trim() };
      setSelectedCard(updatedCard);
      setEditingCard(null);
      setSaveMessage("Карточка сохранена как новая версия игры.");
      router.refresh();
    });
  }

  return (
    <section className="economic-board-viewer" aria-label="Интерактивное поле игры">
      <div className="economic-board-toolbar">
        <div>
          <span>{isPerspective ? "3D-ПЕРСПЕКТИВА" : "ВИД СВЕРХУ"}</span>
          <strong>Поле, клетки и карточки</strong>
        </div>
        <div className="economic-board-controls" aria-label="Управление видом поля">
          <button
            aria-pressed={isPerspective}
            className={isPerspective ? "economic-board-control-active" : ""}
            onClick={() => setIsPerspective(true)}
            title="Показать поле в перспективе"
            type="button"
          >
            3D
          </button>
          <button
            aria-pressed={!isPerspective}
            className={!isPerspective ? "economic-board-control-active" : ""}
            onClick={() => setIsPerspective(false)}
            title="Показать поле сверху"
            type="button"
          >
            2D
          </button>
          <button onClick={() => setZoom((value) => Math.max(0.82, value - 0.08))} type="button">
            −
          </button>
          <button onClick={() => setRotation((value) => value - 15)} type="button">
            ↺
          </button>
          <button onClick={() => setRotation((value) => value + 15)} type="button">
            ↻
          </button>
          <button onClick={() => setZoom((value) => Math.min(1.18, value + 0.08))} type="button">
            +
          </button>
          <button
            className="economic-board-reset"
            onClick={() => {
              setRotation(0);
              setZoom(1);
              setIsPerspective(true);
            }}
            type="button"
          >
            Сбросить
          </button>
        </div>
      </div>

      <div
        aria-label="Перетащите поле, чтобы повернуть его"
        className="economic-board-stage"
        onPointerCancel={stopBoardDrag}
        onPointerDown={handleBoardPointerDown}
        onPointerMove={handleBoardPointerMove}
        onPointerUp={stopBoardDrag}
      >
        <div
          className={`economic-board-surface${isPerspective ? " economic-board-surface-perspective" : ""}`}
          style={{
            transform: `perspective(1100px) rotateX(${isPerspective ? 42 : 0}deg) rotateZ(${rotation}deg) scale(${zoom})`
          }}
        >
          <div
            className="economic-board-core"
            style={boardArt ? { backgroundImage: `url("${boardArt}")` } : undefined}
          >
            <span>{economy ? `${economy.symbol} ${economy.currencyName}` : "ВАША ВАЛЮТА"}</span>
            <strong>{title}</strong>
            <small>{boardArt ? "AI-визуал добавлен" : "AI-визуал появится здесь"}</small>
          </div>
          {cells.map((cell, index) => {
            const position = cellPosition(index, cells.length);

            return (
              <button
                aria-pressed={selectedCellIndex === index}
                className={`economic-board-cell economic-board-cell-${cell.kind}${
                  selectedCellIndex === index ? " economic-board-cell-selected" : ""
                }`}
                key={cell.id}
                onClick={() => {
                  setSelectedCellIndex(index);
                  setSelectedCard(null);
                }}
                style={{ gridColumn: position.column, gridRow: position.row }}
                type="button"
              >
                <b>{index + 1}</b>
                <span>{cell.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="economic-board-inspector" aria-live="polite">
        {selectedCard ? (
          <>
            <span>КАРТОЧКА</span>
            <strong>{selectedCard.title}</strong>
            <p>{selectedCard.text}</p>
            <div className="economic-inspector-actions">
              <button
                className="economic-inspector-edit"
                onClick={() => openCardEditor(selectedCard)}
                type="button"
              >
                Редактировать
              </button>
              <button
                className="economic-inspector-edit economic-inspector-regenerate"
                disabled={isRegenerating}
                onClick={() => regenerateCardArt(selectedCard)}
                type="button"
              >
                {isRegenerating ? "AI рисует…" : "Перерисовать иллюстрацию"}
              </button>
            </div>
          </>
        ) : selectedCell ? (
          <>
            <span>{kindLabels[selectedCell.kind]}</span>
            <strong>{selectedCell.name}</strong>
            <p>
              {selectedCell.price ? `Стоимость: ${selectedCell.price}. ` : ""}
              {selectedCell.rent ? `Базовая аренда: ${selectedCell.rent}. ` : ""}
              {selectedCell.upgradeCost
                ? `Улучшение: ${selectedCell.upgradeCost}.`
                : "Нажмите на карточку ниже, чтобы прочитать её полностью."}
            </p>
          </>
        ) : (
          <p>{concept}</p>
        )}
      </div>

      {editingCard ? (
        <form className="economic-card-editor" onSubmit={saveCard}>
          <div className="economic-card-editor-heading">
            <div>
              <span>РЕДАКТИРОВАНИЕ КАРТОЧКИ</span>
              <strong>{editingCard.category === "event" ? "Событие" : "Возможность"}</strong>
            </div>
            <button aria-label="Закрыть редактор карточки" onClick={closeCardEditor} type="button">
              ×
            </button>
          </div>
          <label>
            Название
            <input
              maxLength={120}
              onChange={(event) => setDraftTitle(event.target.value)}
              required
              value={draftTitle}
            />
          </label>
          <label>
            Текст карточки
            <textarea
              maxLength={900}
              onChange={(event) => setDraftText(event.target.value)}
              required
              rows={4}
              value={draftText}
            />
          </label>
          <div className="economic-card-editor-actions">
            <button disabled={isSaving} type="submit">
              {isSaving ? "Сохраняем…" : "Сохранить карточку"}
            </button>
            <button onClick={closeCardEditor} type="button">
              Отмена
            </button>
          </div>
        </form>
      ) : null}

      {saveMessage ? (
        <p className="economic-card-save-message" role="status">
          {saveMessage}
        </p>
      ) : null}

      {artMessage ? (
        <p className="economic-card-art-message" role="status">
          {artMessage}
        </p>
      ) : null}

      <div className="economic-card-shelf" aria-label="Карточки игры">
        {decks.map((deck) => (
          <article key={deck.id}>
            <header>
              <span>{deck.cards.length} карт</span>
              <strong>{deck.title}</strong>
            </header>
            <div>
              {deck.cards.map((card) => (
                <div className="economic-card-tile" key={card.id}>
                  <button
                    className={`${selectedCard?.id === card.id ? "economic-card-active" : ""}${
                      getCardArt(assets, card.id) ? " economic-card-with-art" : ""
                    }`}
                    onClick={() => {
                      setSelectedCard(card);
                      setArtMessage(null);
                    }}
                    style={
                      getCardArt(assets, card.id)
                        ? {
                            backgroundImage: `linear-gradient(145deg, rgb(255 255 255 / 91%), rgb(241 231 255 / 83%)), url("${getCardArt(assets, card.id)}")`
                          }
                        : undefined
                    }
                    type="button"
                  >
                    <small>{card.category === "event" ? "СОБЫТИЕ" : "ВОЗМОЖНОСТЬ"}</small>
                    <strong>{card.title}</strong>
                  </button>
                  <button
                    aria-label={`Редактировать: ${card.title}`}
                    className="economic-card-edit"
                    onClick={() => openCardEditor(card)}
                    type="button"
                  >
                    Ред.
                  </button>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
