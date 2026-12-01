"use server";

import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/current-user";
import { hasAiProviderConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ImageProviderRequestError } from "@/modules/assets/data/openai-image-provider";
import {
  createGameDesignerInstructions,
  normalizeChatPrompt,
  reviewChatPrompt
} from "@/modules/ai/domain/chat";
import {
  countOwnedAiPromptsSince,
  createModerationEvent,
  createOwnedAiMessage
} from "@/modules/ai/data/supabase-ai-message-repository";
import {
  AiProviderRequestError,
  generateGameDesignerReply
} from "@/modules/ai/data/openai-responses-provider";
import {
  createEditableStarterGame,
  createFirstGameInstructions,
  parseGeneratedGameDesign
} from "@/modules/ai/domain/game-generation";
import { createOwnedGameVersion } from "@/modules/game-design/data/supabase-game-version-repository";
import { getLatestOwnedGameVersion } from "@/modules/game-design/data/supabase-game-version-repository";
import type { GameDesign } from "@/modules/game-design/domain/game-design";
import { isProjectLanguage } from "@/modules/projects/domain/project";
import {
  getOwnedProject,
  updateOwnedProjectSettings
} from "@/modules/projects/data/supabase-project-repository";
import {
  createProjectDescription,
  describeGameBriefForAi,
  getProjectBrief,
  getProjectIdea,
  isAudienceOption,
  isPlayerOption
} from "@/modules/projects/domain/game-brief";
import { isGameVisualStyle } from "@/modules/projects/domain/game-style";

export type AiActionResult =
  | { status: "success"; usedStarter?: boolean }
  | {
      status: "error";
      notice: "aiFailed" | "aiKey" | "aiLimit" | "aiQuota" | "aiSetup" | "aiModerated";
    };

// A first game may require a retry while a temporary free provider is busy.
// Keep enough headroom for a real beta session without making the limit open-ended.
const dailyPromptLimit = 20;

function startOfCurrentDay(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function getFormValue(formData: FormData, field: string): string {
  const value = formData.get(field);
  return typeof value === "string" ? value : "";
}

export async function sendAiMessageAction(formData: FormData): Promise<AiActionResult> {
  const user = await getCurrentUser();
  const projectId = getFormValue(formData, "projectId");

  if (!user || !projectId) {
    return { status: "error", notice: "aiFailed" };
  }

  if (!hasAiProviderConfig()) {
    return { status: "error", notice: "aiSetup" };
  }

  try {
    const content = normalizeChatPrompt(getFormValue(formData, "message"));
    const database = await createSupabaseServerClient();
    const project = await getOwnedProject(database, { ownerId: user.id, projectId });

    if (!project) {
      return { status: "error", notice: "aiFailed" };
    }

    const review = reviewChatPrompt(content);

    if (!review.allowed) {
      await createModerationEvent(database, {
        ownerId: user.id,
        projectId,
        reason: review.reason
      });
      return { status: "error", notice: "aiModerated" };
    }

    const promptCount = await countOwnedAiPromptsSince(database, {
      ownerId: user.id,
      since: startOfCurrentDay()
    });

    if (promptCount >= dailyPromptLimit) {
      return { status: "error", notice: "aiQuota" };
    }

    await createOwnedAiMessage(database, {
      ownerId: user.id,
      projectId,
      role: "user",
      content
    });
    const reply = await generateGameDesignerReply({
      instructions: createGameDesignerInstructions(project.title),
      message: content
    });
    await createOwnedAiMessage(database, {
      ownerId: user.id,
      projectId,
      role: "assistant",
      content: reply
    });
    revalidatePath(`/projects/${projectId}`);
    return { status: "success" };
  } catch (error) {
    if (error instanceof AiProviderRequestError) {
      if (error.status === 401 || error.status === 403) {
        return { status: "error", notice: "aiKey" };
      }

      if (error.status === 402 || error.status === 429) {
        return { status: "error", notice: "aiLimit" };
      }

      if (error.status === 400 || error.status === 404) {
        return { status: "error", notice: "aiSetup" };
      }
    }

    return { status: "error", notice: "aiFailed" };
  }
}

export async function generateFirstGameAction(formData: FormData): Promise<AiActionResult> {
  const user = await getCurrentUser();
  const projectId = getFormValue(formData, "projectId");

  if (!user || !projectId || !hasAiProviderConfig()) {
    return { status: "error", notice: "aiSetup" };
  }

  try {
    const database = await createSupabaseServerClient();
    const project = await getOwnedProject(database, { ownerId: user.id, projectId });

    const projectIdea = getProjectIdea(project?.description ?? null);

    if (!project || !projectIdea) {
      return { status: "error", notice: "aiFailed" };
    }

    const review = reviewChatPrompt(projectIdea);

    if (!review.allowed) {
      await createModerationEvent(database, { ownerId: user.id, projectId, reason: review.reason });
      return { status: "error", notice: "aiModerated" };
    }

    const existingVersion = await getLatestOwnedGameVersion(database, {
      ownerId: user.id,
      projectId
    });

    if (existingVersion) {
      return { status: "error", notice: "aiFailed" };
    }

    const promptCount = await countOwnedAiPromptsSince(database, {
      ownerId: user.id,
      since: startOfCurrentDay()
    });

    if (promptCount >= dailyPromptLimit) {
      return { status: "error", notice: "aiQuota" };
    }

    const generationPrompt = "Создай первую структурированную версию игры по сохранённой идее.";
    await createOwnedAiMessage(database, {
      ownerId: user.id,
      projectId,
      role: "user",
      content: generationPrompt
    });
    const projectBrief = getProjectBrief(project.description);
    const usePropertyEconomy = !projectBrief || projectBrief.gameType === "board";
    const requestedMode = usePropertyEconomy ? "property-economy" : projectBrief.gameType;
    const instructions = createFirstGameInstructions({
      projectTitle: project.title,
      idea: projectIdea,
      style: project.style,
      language: project.language,
      brief: describeGameBriefForAi(projectBrief),
      mode: requestedMode
    });
    let design: GameDesign;
    let usedStarter = false;

    try {
      const reply = await generateGameDesignerReply({ instructions, message: generationPrompt });
      design = parseGeneratedGameDesign(reply, { forcePropertyEconomy: usePropertyEconomy });
    } catch (error) {
      // A starter draft is helpful when a free provider is temporarily slow or
      // produces malformed JSON. It must never conceal a revoked key or a
      // wrong provider/model setting: those need an actionable message.
      if (
        error instanceof AiProviderRequestError &&
        (error.status === 400 ||
          error.status === 401 ||
          error.status === 403 ||
          error.status === 404 ||
          error.status === 402 ||
          error.status === 429)
      ) {
        throw error;
      }

      design = createEditableStarterGame({
        projectTitle: project.title,
        idea: projectIdea,
        language: project.language,
        mode: requestedMode,
        style: project.style,
        playerCount: projectBrief?.players
      });
      usedStarter = true;
    }
    await createOwnedGameVersion(database, { ownerId: user.id, projectId, content: design });
    await createOwnedAiMessage(database, {
      ownerId: user.id,
      projectId,
      role: "assistant",
      content: usedStarter
        ? "Бесплатный AI не успел подготовить полный ответ, поэтому создан редактируемый стартовый черновик."
        : "Первая версия игры создана. Конструктор автоматически начинает собирать визуалы в едином стиле."
    });
    revalidatePath(`/projects/${projectId}`);
    return { status: "success", usedStarter };
  } catch (error) {
    if (error instanceof AiProviderRequestError || error instanceof ImageProviderRequestError) {
      if (error.status === 401 || error.status === 403) {
        return { status: "error", notice: "aiKey" };
      }

      if (error.status === 402 || error.status === 429) {
        return { status: "error", notice: "aiLimit" };
      }

      if (error.status === 400 || error.status === 404) {
        return { status: "error", notice: "aiSetup" };
      }
    }

    return { status: "error", notice: "aiFailed" };
  }
}

/**
 * Re-themes a property game as a fresh version. Text and the visual direction
 * are regenerated together, while the fixed economy blueprint continues to
 * protect the printable component counts and balance.
 */
export async function retuneGameConceptAction(formData: FormData): Promise<AiActionResult> {
  const user = await getCurrentUser();
  const projectId = getFormValue(formData, "projectId");
  const style = getFormValue(formData, "style");
  const audience = getFormValue(formData, "audience");
  const players = getFormValue(formData, "players");
  const language = getFormValue(formData, "language");

  if (
    !user ||
    !projectId ||
    !isGameVisualStyle(style) ||
    !isAudienceOption(audience) ||
    !isPlayerOption(players) ||
    !isProjectLanguage(language)
  ) {
    return { status: "error", notice: "aiFailed" };
  }

  if (!hasAiProviderConfig()) {
    return { status: "error", notice: "aiSetup" };
  }

  try {
    const database = await createSupabaseServerClient();
    const [project, currentVersion] = await Promise.all([
      getOwnedProject(database, { ownerId: user.id, projectId }),
      getLatestOwnedGameVersion(database, { ownerId: user.id, projectId })
    ]);
    const idea = getProjectIdea(project?.description ?? null);

    if (!project || !currentVersion || !idea) {
      return { status: "error", notice: "aiFailed" };
    }

    const review = reviewChatPrompt(idea);

    if (!review.allowed) {
      await createModerationEvent(database, { ownerId: user.id, projectId, reason: review.reason });
      return { status: "error", notice: "aiModerated" };
    }

    const promptCount = await countOwnedAiPromptsSince(database, {
      ownerId: user.id,
      since: startOfCurrentDay()
    });

    if (promptCount >= dailyPromptLimit) {
      return { status: "error", notice: "aiQuota" };
    }

    const brief = { gameType: "board" as const, players, audience };
    const requestLabel = `Пересобрать стиль игры: ${style}; аудитория: ${audience}; игроки: ${players}.`;
    await createOwnedAiMessage(database, {
      ownerId: user.id,
      projectId,
      role: "user",
      content: requestLabel
    });
    const instructions = createFirstGameInstructions({
      projectTitle: project.title,
      idea,
      style,
      language,
      brief: describeGameBriefForAi(brief),
      mode: "property-economy"
    });
    const reply = await generateGameDesignerReply({
      instructions,
      message:
        "Создай новую полную тематическую версию этой игры. Сохрани исходную идею, но измени тон, названия, карточки, валюту и визуальное направление согласно выбранным настройкам."
    });
    const design = parseGeneratedGameDesign(reply, { forcePropertyEconomy: true });
    const updatedProject = await updateOwnedProjectSettings(database, {
      ownerId: user.id,
      projectId,
      description: createProjectDescription(idea, brief),
      language,
      style
    });

    if (!updatedProject) {
      return { status: "error", notice: "aiFailed" };
    }

    // Old art belongs to the former style. Start a clean visual package; the
    // existing sequential visual generator will show progress after refresh.
    await createOwnedGameVersion(database, {
      ownerId: user.id,
      projectId,
      content: { ...design, assets: [] }
    });
    await createOwnedAiMessage(database, {
      ownerId: user.id,
      projectId,
      role: "assistant",
      content:
        "Создана новая версия с обновлённой темой. Конструктор начинает собирать новый пакет визуалов."
    });
    revalidatePath(`/projects/${projectId}`);
    return { status: "success" };
  } catch (error) {
    if (error instanceof AiProviderRequestError) {
      if (error.status === 401 || error.status === 403) {
        return { status: "error", notice: "aiKey" };
      }

      if (error.status === 402 || error.status === 429) {
        return { status: "error", notice: "aiLimit" };
      }

      if (error.status === 400 || error.status === 404) {
        return { status: "error", notice: "aiSetup" };
      }
    }

    return { status: "error", notice: "aiFailed" };
  }
}
