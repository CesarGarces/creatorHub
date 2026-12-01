import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type {
  ModelFavorites,
  ModelSelections,
} from "@creator-hub/shared-types";

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const toastMock = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
);
vi.mock("sonner", () => ({ toast: toastMock }));

import api from "@/lib/api";
import { ModelPreferencesCard } from "@/components/settings/model-preferences-card";
import type { ModelOption } from "@/components/provider-select";
import { useAuthStore } from "@/store/auth.store";
import { useModelPreferencesStore } from "@/store/model-preferences.store";

const apiMock = vi.mocked(api);

function model(
  modelId: string,
  displayName: string,
  taskType: string,
  extra: Partial<ModelOption> = {},
): ModelOption {
  return {
    id: `id-${modelId}`,
    providerSlug: "openrouter",
    modelId,
    displayName,
    taskType,
    tier: "free",
    creditCost: 2,
    isActive: true,
    supportsStreaming: true,
    supportsVision: false,
    description: null,
    tags: [],
    ...extra,
  };
}

const CATALOG = [
  model("openai/gpt", "GPT", "text-generation", { tier: "pro", creditCost: 5 }),
  model("deepseek/v4", "DeepSeek V4", "text-generation"),
  model("google/gemini", "Gemini", "text-generation"),
  model("flux/pro", "Flux Pro", "image-generation"),
  model("sdxl", "SDXL", "image-generation"),
];

const ALL: ModelSelections = { text: null, image: null, video: null };
const NONE: ModelFavorites = { text: [], image: [], video: [] };

/** Answers the catalog and the saved selections like the API. */
function serve(
  selections: ModelSelections = ALL,
  catalog: unknown = CATALOG,
  favorites: ModelFavorites = NONE,
) {
  apiMock.get.mockImplementation(((url: string) =>
    url === "/user/model-preferences"
      ? Promise.resolve({ selections, favorites, updatedAt: null })
      : catalog instanceof Error
        ? Promise.reject(catalog)
        : Promise.resolve(catalog)) as never);
}

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

const section = (name: string) => within(screen.getByRole("region", { name }));

const toggle = (name: string) =>
  screen.getByRole("switch", { name: new RegExp(name) });

async function renderCard(
  selections: ModelSelections = ALL,
  favorites: ModelFavorites = NONE,
) {
  serve(selections, CATALOG, favorites);
  render(<ModelPreferencesCard />);
  await screen.findByRole("region", { name: "Text" });
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  useModelPreferencesStore.setState(
    useModelPreferencesStore.getInitialState(),
    true,
  );
  useAuthStore.setState({
    user: { id: "u1", email: "ana@creator.com", role: "USER", name: "Ana" },
  });
  apiMock.put.mockResolvedValue({});
  apiMock.delete.mockResolvedValue({});
});

describe("Settings → AI models", () => {
  it("lists the active models by category with a toggle each, all on by default", async () => {
    await renderCard();

    expect(apiMock.get).toHaveBeenCalledWith("/ai/models", {
      params: {
        taskTypes: "text-generation,image-generation,video-generation",
      },
    });
    expect(apiMock.get).toHaveBeenCalledWith("/user/model-preferences");

    const text = section("Text");
    expect(text.getAllByRole("switch")).toHaveLength(3);
    expect(text.getByText("All shown (3)")).toBeTruthy();
    expect(text.getByText("PRO")).toBeTruthy();
    expect(text.getByText("5 cr")).toBeTruthy();
    expect(section("Image").getAllByRole("switch")).toHaveLength(2);
    expect(
      section("Video").getByText(
        "No models of this type are available right now.",
      ),
    ).toBeTruthy();

    for (const control of screen.getAllByRole("switch")) {
      expect(control.getAttribute("aria-checked")).toBe("true");
    }
    expect(
      (
        screen.getByRole("button", {
          name: "Show all models",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("switching a model off takes it off the tools' menu and saves", async () => {
    await renderCard();

    fireEvent.click(toggle("GPT"));
    await flush();

    expect(toggle("GPT").getAttribute("aria-checked")).toBe("false");
    expect(section("Text").getByText("2 of 3 shown")).toBeTruthy();
    expect(useModelPreferencesStore.getState().selections.text).toEqual([
      "deepseek/v4",
      "google/gemini",
    ]);
    expect(apiMock.put).toHaveBeenCalledWith("/user/model-preferences", {
      selections: {
        text: ["deepseek/v4", "google/gemini"],
        image: null,
        video: null,
      },
      favorites: NONE,
    });
    // Other categories are untouched.
    expect(section("Image").getByText("All shown (2)")).toBeTruthy();
  });

  it("shows the saved selection", async () => {
    await renderCard({ ...ALL, image: ["sdxl"] });

    expect(toggle("Flux Pro").getAttribute("aria-checked")).toBe("false");
    expect(toggle("SDXL").getAttribute("aria-checked")).toBe("true");
    expect(section("Image").getByText("1 of 2 shown")).toBeTruthy();
  });

  it("keeps at least one model per category", async () => {
    await renderCard({ ...ALL, image: ["sdxl"] });

    const last = toggle("SDXL") as HTMLButtonElement;
    expect(last.disabled).toBe(true);
    expect(last.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      document.getElementById(last.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toContain("Each type keeps at least one model");

    // Another one can be taken off while two are left.
    expect((toggle("Flux Pro") as HTMLButtonElement).disabled).toBe(false);
  });

  it("switching every model on again goes back to 'all models'", async () => {
    await renderCard({ ...ALL, image: ["sdxl"] });

    fireEvent.click(toggle("Flux Pro"));
    await flush();

    expect(useModelPreferencesStore.getState().selections.image).toBeNull();
    expect(section("Image").getByText("All shown (2)")).toBeTruthy();
  });

  it("'Select all' puts a category back on every model", async () => {
    await renderCard({ ...ALL, text: ["openai/gpt"] });

    fireEvent.click(
      screen.getByRole("button", { name: "Select all Text models" }),
    );
    await flush();

    expect(useModelPreferencesStore.getState().selections.text).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Select all Text models" }),
    ).toBeNull();
  });

  it("reset shows every model everywhere", async () => {
    await renderCard({ ...ALL, text: ["openai/gpt"], image: ["sdxl"] });

    fireEvent.click(screen.getByRole("button", { name: "Show all models" }));
    await flush();

    expect(apiMock.delete).toHaveBeenCalledWith("/user/model-preferences");
    expect(useModelPreferencesStore.getState().selections).toEqual(ALL);
    expect(toastMock.success).toHaveBeenCalledWith(
      "Your tools list every model again.",
    );
  });

  it("tells the user when a change couldn't be saved", async () => {
    apiMock.put.mockRejectedValue(new Error("500"));
    await renderCard();

    fireEvent.click(toggle("GPT"));
    await flush();
    await flush();

    expect(toastMock.error).toHaveBeenCalledWith(
      "Couldn't save your models. Your last change was undone.",
    );
    expect(toggle("GPT").getAttribute("aria-checked")).toBe("true");
  });

  it("offers a retry when the models can't be loaded", async () => {
    serve(ALL, new Error("offline"));
    render(<ModelPreferencesCard />);

    expect(await screen.findByText("Couldn't load the models.")).toBeTruthy();

    serve(ALL);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("region", { name: "Text" })).toBeTruthy();
  });

  it("searches by name or id once there are many models", async () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      model(`vendor/m-${i}`, `Model ${i}`, "text-generation"),
    );
    serve(ALL, [...many, model("flux/pro", "Flux Pro", "image-generation")]);
    render(<ModelPreferencesCard />);
    const search = await screen.findByRole("searchbox", {
      name: "Search models",
    });

    fireEvent.change(search, { target: { value: "m-7" } });

    expect(section("Text").getAllByRole("switch")).toHaveLength(1);
    expect(section("Text").getByText("Model 7")).toBeTruthy();
    expect(
      section("Image").getByText("No models match your search."),
    ).toBeTruthy();
  });

  it("says what each model is best for and which ones stand out", async () => {
    serve(ALL, [
      model("deepseek/flash", "DeepSeek Flash", "text-generation", {
        creditCost: 1,
        tags: ["fast"],
      }),
      model("anthropic/claude", "Claude", "text-generation", {
        creditCost: 12,
        tags: ["high-quality", "long-context"],
      }),
      model("kling/v2", "Kling", "video-generation", {
        supportsVision: true,
      }),
    ]);
    render(<ModelPreferencesCard />);
    await screen.findByRole("region", { name: "Text" });

    const row = (name: string) => toggle(name).closest("li")!;
    expect(row("DeepSeek Flash").textContent).toContain(
      "Best for fast results",
    );
    expect(row("DeepSeek Flash").textContent).toContain("Lowest cost");
    expect(row("Claude").textContent).toContain(
      "Best for high-quality results and long documents",
    );
    expect(row("Claude").textContent).toContain("Top quality");
    // A single video model: nothing to compare it with.
    expect(row("Kling").textContent).toContain("Best for animating an image");
    expect(row("Kling").querySelector("[data-model-badge]")).toBeNull();
    // The id is still there on hover.
    expect(
      within(row("Claude")).getByText("Claude").getAttribute("title"),
    ).toBe("anthropic/claude");
  });

  describe("favorites (★)", () => {
    const star = (name: string) =>
      screen.getByRole("button", { name: `Favorite: ${name}` });

    it("every model has a star, off by default", async () => {
      await renderCard();

      expect(
        screen.getAllByRole("button", { name: /^Favorite:/ }),
      ).toHaveLength(5);
      expect(star("DeepSeek V4").getAttribute("aria-pressed")).toBe("false");
      expect(
        screen.getByText(/favorites go first in the model menu/),
      ).toBeTruthy();
    });

    it("shows the saved favorites", async () => {
      await renderCard(ALL, { ...NONE, text: ["google/gemini"] });

      expect(star("Gemini").getAttribute("aria-pressed")).toBe("true");
      expect(star("GPT").getAttribute("aria-pressed")).toBe("false");
    });

    it("a tap makes a model a favorite (and another takes it back), saved", async () => {
      await renderCard();

      fireEvent.click(star("DeepSeek V4"));
      await flush();
      expect(star("DeepSeek V4").getAttribute("aria-pressed")).toBe("true");
      expect(apiMock.put).toHaveBeenLastCalledWith("/user/model-preferences", {
        selections: ALL,
        favorites: { ...NONE, text: ["deepseek/v4"] },
      });

      fireEvent.click(star("DeepSeek V4"));
      await flush();
      expect(star("DeepSeek V4").getAttribute("aria-pressed")).toBe("false");
      expect(useModelPreferencesStore.getState().savedFavorites.text).toEqual(
        [],
      );
    });

    it("switching a favorite off takes its star away", async () => {
      await renderCard(ALL, { ...NONE, text: ["openai/gpt"] });

      fireEvent.click(toggle("GPT"));
      await flush();

      expect(star("GPT").getAttribute("aria-pressed")).toBe("false");
      expect(useModelPreferencesStore.getState().favorites.text).toEqual([]);
    });

    it("starring a model that is off switches it on too, in one save", async () => {
      await renderCard({ ...ALL, image: ["sdxl"] });
      expect(toggle("Flux Pro").getAttribute("aria-checked")).toBe("false");

      fireEvent.click(star("Flux Pro"));
      await flush();

      expect(toggle("Flux Pro").getAttribute("aria-checked")).toBe("true");
      expect(star("Flux Pro").getAttribute("aria-pressed")).toBe("true");
      expect(apiMock.put).toHaveBeenCalledTimes(1);
      expect(apiMock.put).toHaveBeenCalledWith("/user/model-preferences", {
        selections: ALL, // both image models on again = "all models"
        favorites: { ...NONE, image: ["flux/pro"] },
      });
    });

    it("the star's row text still switches the model (label stays linked)", async () => {
      await renderCard();

      fireEvent.click(screen.getByText("DeepSeek V4"));
      await flush();

      expect(toggle("DeepSeek V4").getAttribute("aria-checked")).toBe("false");
    });
  });

  it("has no search box for a short list", async () => {
    await renderCard();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});
