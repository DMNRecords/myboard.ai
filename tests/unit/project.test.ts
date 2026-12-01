import { describe, expect, it } from "vitest";

import {
  archiveProject,
  createProjectTitleFromIdea,
  createDraftProject,
  isProjectLanguage,
  normalizeProjectIdea,
  normalizeProjectTitle
} from "../../src/modules/projects/domain/project";
import {
  createProjectDescription,
  getProjectBrief,
  getProjectIdea,
  isAudienceOption
} from "../../src/modules/projects/domain/game-brief";
import {
  getGameVisualStyleTitle,
  isGameVisualStyle
} from "../../src/modules/projects/domain/game-style";

describe("project domain", () => {
  const createdAt = new Date("2026-11-12T10:00:00.000Z");

  it("creates a version-one private draft with a normalized title", () => {
    expect(
      createDraftProject({
        id: "project-1",
        ownerId: "user-1",
        title: "  Темиртау: история города  ",
        language: "ru",
        createdAt
      })
    ).toMatchObject({
      title: "Темиртау: история города",
      status: "draft",
      version: 1,
      archivedAt: null
    });
  });

  it("does not allow a blank project title", () => {
    expect(() =>
      createDraftProject({
        id: "project-1",
        ownerId: "user-1",
        title: "   ",
        language: "kk",
        createdAt
      })
    ).toThrow("Project title must not be empty.");
  });

  it("keeps a project idea and derives a short initial title", () => {
    const idea = "Городская игра о Темиртау в стиле нуар. С маршрутами и историями.";

    expect(normalizeProjectIdea(idea)).toBe(idea);
    expect(createProjectTitleFromIdea(idea)).toBe("Городская игра о Темиртау в стиле нуар");
  });

  it("rejects titles longer than the database constraint", () => {
    expect(() => normalizeProjectTitle("a".repeat(121))).toThrow(
      "Project title must not exceed 120 characters."
    );
  });

  it("accepts only supported project languages", () => {
    expect(isProjectLanguage("ru")).toBe(true);
    expect(isProjectLanguage("de")).toBe(false);
  });

  it("archives a draft without changing its version", () => {
    const project = createDraftProject({
      id: "project-1",
      ownerId: "user-1",
      title: "Temirtau",
      language: "en",
      createdAt
    });
    const archivedAt = new Date("2026-11-12T11:00:00.000Z");

    expect(archiveProject(project, archivedAt)).toMatchObject({
      status: "archived",
      archivedAt,
      updatedAt: archivedAt,
      version: 1
    });
  });

  it("keeps the visual creator choices with the idea without exposing them as prose", () => {
    const description = createProjectDescription("Игра о городе", {
      gameType: "strategy",
      players: "3–6",
      audience: "friends"
    });

    expect(getProjectIdea(description)).toBe("Игра о городе");
    expect(getProjectBrief(description)).toEqual({
      gameType: "strategy",
      players: "3–6",
      audience: "friends"
    });
  });

  it("recognises the expanded audience and visual-style presets", () => {
    expect(isAudienceOption("colleagues")).toBe(true);
    expect(isGameVisualStyle("fantasy")).toBe(true);
    expect(getGameVisualStyleTitle("mystic")).toBe("Мистика");
    expect(isGameVisualStyle("watercolor")).toBe(false);
  });
});
