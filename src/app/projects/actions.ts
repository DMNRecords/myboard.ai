"use server";

import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/current-user";
import { hasSupabasePublicConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  archiveOwnedProject,
  createOwnedProject,
  deleteOwnedProject,
  renameOwnedProject
} from "@/modules/projects/data/supabase-project-repository";
import {
  createProjectTitleFromIdea,
  isProjectLanguage,
  normalizeProjectIdea,
  normalizeProjectTitle
} from "@/modules/projects/domain/project";
import {
  createProjectDescription,
  isAudienceOption,
  isGameType,
  isPlayerOption
} from "@/modules/projects/domain/game-brief";
import { isGameVisualStyle } from "@/modules/projects/domain/game-style";

export type ProjectActionResult =
  { status: "error"; message: string } | { status: "success"; message: string; projectId?: string };

export type GuestSessionActionResult = { status: "error"; message: string } | { status: "success" };

function getFormString(formData: FormData, field: string): string {
  const value = formData.get(field);
  return typeof value === "string" ? value : "";
}

async function getActionContext(): Promise<{
  database: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  userId: string;
} | null> {
  const user = await getCurrentUser();

  if (!user) {
    return null;
  }

  return { database: await createSupabaseServerClient(), userId: user.id };
}

function invalidProjectResult(): ProjectActionResult {
  return { status: "error", message: "Проверьте данные проекта и попробуйте снова." };
}

function unavailableProjectResult(): ProjectActionResult {
  return { status: "error", message: "Проект не найден или недоступен." };
}

function normalizeStyle(value: string): string | null {
  return isGameVisualStyle(value) ? value : null;
}

export async function startGuestSessionAction(): Promise<GuestSessionActionResult> {
  if (!hasSupabasePublicConfig()) {
    return {
      status: "error",
      message: "Гостевая студия пока не подключена к Supabase. Проверьте настройки проекта."
    };
  }

  const currentUser = await getCurrentUser();

  if (currentUser) {
    return { status: "success" };
  }

  try {
    const database = await createSupabaseServerClient();
    const { error } = await database.auth.signInAnonymously();

    if (error) {
      const anonymousSignInIsDisabled =
        /anonymous.*(?:disable|enable)|(?:disable|enable).*anonymous/i.test(error.message);

      return {
        status: "error",
        message: anonymousSignInIsDisabled
          ? "Гостевой режим выключен. В Supabase включите Allow anonymous sign-ins и повторите попытку."
          : "Не удалось открыть гостевую студию. Проверьте подключение и настройки Supabase, затем повторите попытку."
      };
    }

    revalidatePath("/projects");
    return { status: "success" };
  } catch {
    return {
      status: "error",
      message: "Не удалось открыть гостевую студию. Проверьте соединение и повторите попытку."
    };
  }
}

export async function createProjectAction(formData: FormData): Promise<ProjectActionResult> {
  const context = await getActionContext();

  if (!context) {
    return {
      status: "error",
      message: "Гостевая студия ещё подключается. Повторите попытку через секунду."
    };
  }

  const language = getFormString(formData, "language");

  if (!isProjectLanguage(language)) {
    return invalidProjectResult();
  }

  try {
    const idea = normalizeProjectIdea(getFormString(formData, "idea"));
    const gameType = getFormString(formData, "gameType");
    const players = getFormString(formData, "players");
    const audience = getFormString(formData, "audience");

    if (!isGameType(gameType) || !isPlayerOption(players) || !isAudienceOption(audience)) {
      return invalidProjectResult();
    }

    const project = await createOwnedProject(context.database, {
      ownerId: context.userId,
      title: createProjectTitleFromIdea(idea),
      language,
      description: createProjectDescription(idea, { gameType, players, audience }),
      style: normalizeStyle(getFormString(formData, "style"))
    });
    revalidatePath("/projects");
    return { status: "success", message: "Проект создан.", projectId: project.id };
  } catch {
    return { status: "error", message: "Не удалось создать проект. Повторите попытку." };
  }
}

export async function renameProjectAction(formData: FormData): Promise<ProjectActionResult> {
  const context = await getActionContext();

  if (!context) {
    return {
      status: "error",
      message: "Гостевая студия ещё подключается. Повторите попытку через секунду."
    };
  }

  const projectId = getFormString(formData, "projectId");

  if (!projectId) {
    return invalidProjectResult();
  }

  try {
    const project = await renameOwnedProject(context.database, {
      ownerId: context.userId,
      projectId,
      title: normalizeProjectTitle(getFormString(formData, "title"))
    });

    if (!project) {
      return unavailableProjectResult();
    }

    revalidatePath("/projects");
    return { status: "success", message: "Название проекта обновлено." };
  } catch {
    return { status: "error", message: "Не удалось обновить проект. Повторите попытку." };
  }
}

export async function archiveProjectAction(formData: FormData): Promise<ProjectActionResult> {
  const context = await getActionContext();
  const projectId = getFormString(formData, "projectId");

  if (!context) {
    return {
      status: "error",
      message: "Гостевая студия ещё подключается. Повторите попытку через секунду."
    };
  }

  if (!projectId) {
    return invalidProjectResult();
  }

  try {
    const project = await archiveOwnedProject(context.database, {
      ownerId: context.userId,
      projectId,
      archivedAt: new Date()
    });

    if (!project) {
      return unavailableProjectResult();
    }

    revalidatePath("/projects");
    return { status: "success", message: "Проект архивирован." };
  } catch {
    return { status: "error", message: "Не удалось архивировать проект. Повторите попытку." };
  }
}

export async function deleteProjectAction(formData: FormData): Promise<ProjectActionResult> {
  const context = await getActionContext();
  const projectId = getFormString(formData, "projectId");

  if (!context) {
    return {
      status: "error",
      message: "Гостевая студия ещё подключается. Повторите попытку через секунду."
    };
  }

  if (!projectId) {
    return invalidProjectResult();
  }

  try {
    const wasDeleted = await deleteOwnedProject(context.database, {
      ownerId: context.userId,
      projectId
    });

    if (!wasDeleted) {
      return unavailableProjectResult();
    }

    revalidatePath("/projects");
    return { status: "success", message: "Проект удалён." };
  } catch {
    return { status: "error", message: "Не удалось удалить проект. Повторите попытку." };
  }
}
