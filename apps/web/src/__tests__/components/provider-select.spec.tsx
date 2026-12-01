import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

import api from "@/lib/api";
import {
  ProviderSelect,
  mapModesToTaskTypes,
  type ModelOption,
} from "@/components/provider-select";
import { useCreditsStore } from "@/store/credits.store";
import { useAuthStore } from "@/store/auth.store";
import { useModelPreferencesStore } from "@/store/model-preferences.store";
import { I18nProvider } from "@/i18n/i18n-provider";
import { __resetClientLocaleForTests } from "@/i18n/runtime";

const get = vi.mocked(api.get);

function model(overrides: Partial<ModelOption>): ModelOption {
  return {
    id: overrides.modelId ?? "m",
    providerSlug: "openrouter",
    modelId: "m",
    displayName: "Model",
    taskType: "text-generation",
    tier: "free",
    creditCost: 1,
    isActive: true,
    supportsStreaming: true,
    supportsVision: false,
    description: null,
    tags: [],
    ...overrides,
  };
}

const FREE_MODEL = model({
  id: "1",
  modelId: "deepseek/v4",
  displayName: "DeepSeek V4",
  creditCost: 1,
});
const PRO_MODEL = model({
  id: "2",
  modelId: "anthropic/claude",
  displayName: "Claude",
  tier: "pro",
  creditCost: 5,
});

describe("mapModesToTaskTypes", () => {
  it("maps tool modes to unique task types and ignores unknown modes", () => {
    expect(mapModesToTaskTypes(["chat", "text", "translation"])).toEqual([
      "text-generation",
    ]);
    expect(mapModesToTaskTypes(["image", "video", "audio"])).toEqual([
      "image-generation",
      "video-generation",
    ]);
    expect(mapModesToTaskTypes([])).toEqual([]);
  });
});

describe("ProviderSelect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCreditsStore.setState({ plan: "FREE" });
    useAuthStore.setState({ user: null });
    useModelPreferencesStore.setState(
      useModelPreferencesStore.getInitialState(),
      true,
    );
  });

  it("requests only models for the tool's task types", async () => {
    get.mockResolvedValue([]);
    render(
      <ProviderSelect
        toolModes={["image", "chat"]}
        value=""
        onChange={vi.fn()}
      />,
    );

    await screen.findByText("No models available for this tool.");
    expect(get).toHaveBeenCalledWith("/ai/models", {
      params: { taskTypes: "image-generation,text-generation" },
    });
  });

  it("lists only vision models when the tool sends images", async () => {
    const vision = model({
      id: "v",
      modelId: "google/gemini-2.5-flash",
      displayName: "Gemini 2.5 Flash",
      supportsVision: true,
      creditCost: 4,
    });
    get.mockResolvedValue([FREE_MODEL, vision]);
    const onChange = vi.fn();

    render(
      <ProviderSelect
        toolModes={["text"]}
        requireVision
        value=""
        onChange={onChange}
      />,
    );

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("google/gemini-2.5-flash", vision),
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.queryByText("DeepSeek V4")).toBeNull();
  });

  it("shows the tool's message when no model qualifies", async () => {
    get.mockResolvedValue([FREE_MODEL]);
    render(
      <ProviderSelect
        toolModes={["text"]}
        requireVision
        value=""
        onChange={vi.fn()}
        emptyMessage="No vision model is active."
      />,
    );
    await screen.findByText("No vision model is active.");
  });

  it("does not query the API when the tool has no known modes", async () => {
    render(
      <ProviderSelect toolModes={["audio"]} value="" onChange={vi.fn()} />,
    );

    await screen.findByText("No models available for this tool.");
    expect(get).not.toHaveBeenCalled();
  });

  it("shows a loading state while models load", () => {
    get.mockReturnValue(new Promise(() => {}));
    render(<ProviderSelect toolModes={["chat"]} value="" onChange={vi.fn()} />);
    expect(screen.getByText("Loading models...")).toBeTruthy();
  });

  it("auto-selects the first model when the current value is not available", async () => {
    get.mockResolvedValue([FREE_MODEL, PRO_MODEL]);
    const onChange = vi.fn();

    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="removed/model"
        onChange={onChange}
      />,
    );

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("deepseek/v4", FREE_MODEL),
    );
  });

  it("keeps a valid current selection", async () => {
    get.mockResolvedValue([FREE_MODEL, PRO_MODEL]);
    const onChange = vi.fn();

    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="anthropic/claude"
        onChange={onChange}
      />,
    );

    await screen.findByText("Claude");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("5 cr")).toBeTruthy();
  });

  it("de-duplicates models by modelId, preferring the active entry", async () => {
    get.mockResolvedValue([
      model({
        id: "a",
        modelId: "dup",
        displayName: "Inactive copy",
        isActive: false,
      }),
      model({
        id: "b",
        modelId: "dup",
        displayName: "Active copy",
        isActive: true,
      }),
    ]);

    render(
      <ProviderSelect toolModes={["chat"]} value="dup" onChange={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]!.textContent).toContain("Active copy");
  });

  it("selects a model from the dropdown and closes it", async () => {
    get.mockResolvedValue([FREE_MODEL, PRO_MODEL]);
    useCreditsStore.setState({ plan: "PRO" });
    const onChange = vi.fn();

    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="deepseek/v4"
        onChange={onChange}
        label="Chat model"
      />,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    expect(screen.getByRole("listbox", { name: "Chat model" })).toBeTruthy();

    fireEvent.click(screen.getByRole("option", { name: /Claude/ }));

    expect(onChange).toHaveBeenCalledWith("anthropic/claude", PRO_MODEL);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("prevents FREE users from choosing PRO models", async () => {
    get.mockResolvedValue([FREE_MODEL, PRO_MODEL]);
    const onChange = vi.fn();

    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="deepseek/v4"
        onChange={onChange}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    const pro = screen.getByRole("option", {
      name: /Claude/,
    }) as HTMLButtonElement;
    expect(pro.disabled).toBe(true);
    expect(pro.textContent).toContain("(upgrade)");
    fireEvent.click(pro);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes the dropdown on an outside click", async () => {
    get.mockResolvedValue([FREE_MODEL]);
    render(
      <div>
        <p>outside</p>
        <ProviderSelect
          toolModes={["chat"]}
          value="deepseek/v4"
          onChange={vi.fn()}
        />
      </div>,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    expect(screen.getByRole("listbox")).toBeTruthy();

    fireEvent.mouseDown(screen.getByText("outside"));

    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("cannot be opened when disabled", async () => {
    get.mockResolvedValue([FREE_MODEL]);
    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="deepseek/v4"
        onChange={vi.fn()}
        disabled
      />,
    );

    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("treats API failures as 'no models'", async () => {
    get.mockRejectedValue(new Error("500"));
    render(<ProviderSelect toolModes={["chat"]} value="" onChange={vi.fn()} />);

    expect(
      await screen.findByText("No models available for this tool."),
    ).toBeTruthy();
  });
});

describe("ProviderSelect — the user's models (Settings → AI models)", () => {
  const GPT = model({ id: "g", modelId: "openai/gpt", displayName: "GPT" });
  const GEMINI = model({
    id: "v",
    modelId: "google/gemini",
    displayName: "Gemini",
    supportsVision: true,
  });
  const FLUX = model({
    id: "f",
    modelId: "flux/pro",
    displayName: "Flux",
    taskType: "image-generation",
  });

  /** Answers /ai/models and /user/model-preferences like the API. */
  function serve(
    catalog: ModelOption[],
    preferences: unknown = {
      selections: { text: null, image: null, video: null },
    },
  ) {
    get.mockImplementation(((url: string) =>
      url === "/user/model-preferences"
        ? preferences instanceof Promise
          ? preferences
          : Promise.resolve(preferences)
        : Promise.resolve(catalog)) as never);
  }

  const choose = (text: string[] | null, image: string[] | null = null) => ({
    selections: { text, image, video: null },
    updatedAt: "2026-12-02T10:00:00.000Z",
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useCreditsStore.setState({ plan: "PRO" });
    useAuthStore.setState({
      user: { id: "u1", email: "ana@example.com", role: "USER" },
    });
    useModelPreferencesStore.setState(
      useModelPreferencesStore.getInitialState(),
      true,
    );
  });

  it("lists only the models the user chose, and picks the first of them", async () => {
    serve(
      [FREE_MODEL, GPT, PRO_MODEL],
      choose(["openai/gpt", "anthropic/claude"]),
    );
    const onChange = vi.fn();

    render(
      <ProviderSelect toolModes={["chat"]} value="" onChange={onChange} />,
    );

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("openai/gpt", GPT),
    );
    // Never a detour through the full list first.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/user/model-preferences");

    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining("GPT"),
      expect.stringContaining("Claude"),
    ]);
    expect(screen.queryByText("DeepSeek V4")).toBeNull();
  });

  it("waits for the user's models before listing or picking one", async () => {
    let answer!: (value: unknown) => void;
    serve(
      [FREE_MODEL, GPT],
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const onChange = vi.fn();

    render(
      <ProviderSelect toolModes={["chat"]} value="" onChange={onChange} />,
    );

    expect(await screen.findByText("Loading models...")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 0));
    expect(onChange).not.toHaveBeenCalled();

    answer(choose(["openai/gpt"]));
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("openai/gpt", GPT),
    );
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("only filters the tool's own category", async () => {
    // Text is customized, images aren't: an image tool lists every image model.
    serve([FLUX], choose(["openai/gpt"]));
    const onChange = vi.fn();

    render(
      <ProviderSelect toolModes={["image"]} value="" onChange={onChange} />,
    );

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("flux/pro", FLUX),
    );
    expect(screen.queryByText(/None of your chosen models/)).toBeNull();
  });

  it("keeps the current model when it's on the user's list", async () => {
    serve([FREE_MODEL, GPT], choose(["deepseek/v4", "openai/gpt"]));
    const onChange = vi.fn();

    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="openai/gpt"
        onChange={onChange}
      />,
    );

    await screen.findByText("GPT");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("switches to the user's first model when the current one is taken off the list", async () => {
    serve([FREE_MODEL, GPT]);
    const onChange = vi.fn();
    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="deepseek/v4"
        onChange={onChange}
      />,
    );
    await screen.findByText("DeepSeek V4");
    expect(onChange).not.toHaveBeenCalled();

    // e.g. changed in Settings while the chat widget is open
    act(() => {
      useModelPreferencesStore.setState({
        selections: { text: ["openai/gpt"], image: null, video: null },
      });
    });

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("openai/gpt", GPT),
    );
  });

  it("shows every model, with a hint, when none of the chosen ones fits the tool", async () => {
    // The Video Clipper needs a vision model; the user only kept GPT.
    serve([GPT, GEMINI], choose(["openai/gpt"]));
    const onChange = vi.fn();

    render(
      <ProviderSelect
        toolModes={["text"]}
        requireVision
        value=""
        onChange={onChange}
      />,
    );

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("google/gemini", GEMINI),
    );
    expect(
      screen.getByText(/None of your chosen models works here/),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Edit my models" }).getAttribute("href"),
    ).toBe("/settings#models");
  });

  it("links to Settings → AI models from the open menu", async () => {
    serve([FREE_MODEL]);
    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="deepseek/v4"
        onChange={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    const link = screen.getByRole("link", { name: "Manage my models" });
    expect(link.getAttribute("href")).toBe("/settings#models");

    // jsdom can't navigate; the menu closing is what matters here.
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("lists every model when the user's models can't be loaded", async () => {
    get.mockImplementation(((url: string) =>
      url === "/user/model-preferences"
        ? Promise.reject(new Error("offline"))
        : Promise.resolve([FREE_MODEL, GPT])) as never);
    render(
      <ProviderSelect
        toolModes={["chat"]}
        value="deepseek/v4"
        onChange={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { expanded: false }));
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });
});

describe("ProviderSelect — model tips", () => {
  const FAST = model({
    id: "f",
    modelId: "deepseek/flash",
    displayName: "DeepSeek Flash",
    creditCost: 1,
    tags: ["fast", "cheap"],
  });
  const SMART = model({
    id: "s",
    modelId: "anthropic/claude",
    displayName: "Claude",
    creditCost: 12,
    tags: ["high-quality", "long-context"],
    description: "Anthropic's most capable model for writing.",
  });
  const PLAIN = model({
    id: "p",
    modelId: "qwen/qwen",
    displayName: "Qwen",
    creditCost: 4,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useCreditsStore.setState({ plan: "PRO" });
    useAuthStore.setState({ user: null });
  });

  async function openMenu(models: ModelOption[], modes = ["chat"]) {
    get.mockResolvedValue(models);
    render(
      <ProviderSelect
        toolModes={modes}
        value={models[0]!.modelId}
        onChange={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));
  }

  const option = (name: RegExp) => screen.getByRole("option", { name });

  it("says what each model is best for", async () => {
    await openMenu([FAST, SMART, PLAIN]);

    expect(option(/DeepSeek Flash/).textContent).toContain(
      "Best for fast results and frequent use on a budget",
    );
    expect(option(/Claude/).textContent).toContain(
      "Best for high-quality results and long documents",
    );
    // Nothing stands out: the everyday use of its category.
    expect(option(/Qwen/).textContent).toContain("Best for everyday chat");
  });

  it("marks the cheapest and the top quality models, with a tip on which to use", async () => {
    await openMenu([FAST, SMART, PLAIN]);

    expect(option(/DeepSeek Flash/).textContent).toContain("Lowest cost");
    expect(option(/Claude/).textContent).toContain("Top quality");
    expect(option(/Qwen/).querySelector("[data-model-badge]")).toBeNull();

    const listbox = screen.getByRole("listbox");
    const tip = document.getElementById(
      listbox.getAttribute("aria-describedby")!,
    );
    expect(tip?.textContent).toBe(
      "Tip: use a Top quality model for final content and a Lowest cost one for drafts and tests.",
    );
  });

  it("no badges nor menu tip when they wouldn't tell models apart", async () => {
    await openMenu([PLAIN, { ...PLAIN, id: "p2", modelId: "qwen/qwen-2" }]);

    expect(document.querySelector("[data-model-badge]")).toBeNull();
    expect(screen.getByRole("listbox").hasAttribute("aria-describedby")).toBe(
      false,
    );
  });

  it("shows the model's description on hover", async () => {
    await openMenu([FAST, SMART]);

    expect(option(/Claude/).getAttribute("title")).toBe(
      "Anthropic's most capable model for writing.",
    );
    expect(option(/DeepSeek Flash/).getAttribute("title")).toBe(
      "DeepSeek Flash",
    );
  });

  it("tips for image and video models", async () => {
    const editor = model({
      id: "e",
      modelId: "qwen/image-edit",
      displayName: "Qwen Image Edit",
      taskType: "image-generation",
      tags: ["image-editing"],
    });
    const kling = model({
      id: "k",
      modelId: "kling/v2",
      displayName: "Kling",
      taskType: "video-generation",
      supportsVision: true,
      tags: ["video", "long-form"],
    });
    await openMenu([editor, kling], ["image", "video"]);

    expect(option(/Qwen Image Edit/).textContent).toContain(
      "Best for editing images",
    );
    expect(option(/Kling/).textContent).toContain(
      "Best for animating an image and longer clips",
    );
  });

  it("speaks the interface language", async () => {
    get.mockResolvedValue([FAST, SMART]);
    render(
      <I18nProvider initialLocale="es">
        <ProviderSelect
          toolModes={["chat"]}
          value="deepseek/flash"
          onChange={vi.fn()}
        />
      </I18nProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    expect(option(/DeepSeek Flash/).textContent).toContain(
      "Ideal para resultados rápidos y uso frecuente con poco presupuesto",
    );
    expect(option(/DeepSeek Flash/).textContent).toContain("Menor costo");
    expect(option(/Claude/).textContent).toContain("Máxima calidad");
    __resetClientLocaleForTests();
  });
});

describe("ProviderSelect — favorite models", () => {
  const A = model({ id: "a", modelId: "a/one", displayName: "Alpha" });
  const B = model({ id: "b", modelId: "b/two", displayName: "Bravo" });
  const C = model({ id: "c", modelId: "c/three", displayName: "Charlie" });
  function serve(
    catalog: ModelOption[],
    favorites: Record<string, string[]>,
    selections: Record<string, string[] | null> = {},
  ) {
    get.mockImplementation(((url: string) =>
      Promise.resolve(
        url === "/user/model-preferences"
          ? {
              selections: {
                text: null,
                image: null,
                video: null,
                ...selections,
              },
              favorites: { text: [], image: [], video: [], ...favorites },
              updatedAt: null,
            }
          : catalog,
      )) as never);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    useCreditsStore.setState({ plan: "PRO" });
    useAuthStore.setState({
      user: { id: "u1", email: "ana@example.com", role: "USER" },
    });
    useModelPreferencesStore.setState(
      useModelPreferencesStore.getInitialState(),
      true,
    );
  });

  it("lists the favorites first, under their own heading", async () => {
    serve([A, B, C], { text: ["c/three"] });
    render(
      <ProviderSelect toolModes={["chat"]} value="a/one" onChange={vi.fn()} />,
    );

    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    const favorites = screen.getByRole("group", { name: "Favorites" });
    const others = screen.getByRole("group", { name: "Other models" });
    expect(
      within(favorites)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([expect.stringContaining("Charlie")]);
    expect(
      within(others)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([
      expect.stringContaining("Alpha"),
      expect.stringContaining("Bravo"),
    ]);
    // Keyboard/reading order: favorites first.
    expect(screen.getAllByRole("option")[0]!.textContent).toContain("Charlie");
  });

  it("a tool with no model chosen starts with the first favorite", async () => {
    serve([A, B, C], { text: ["b/two", "c/three"] });
    const onChange = vi.fn();

    render(
      <ProviderSelect toolModes={["chat"]} value="" onChange={onChange} />,
    );

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("b/two", B));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps the tool's current model even if it isn't a favorite", async () => {
    serve([A, B, C], { text: ["c/three"] });
    const onChange = vi.fn();

    render(
      <ProviderSelect toolModes={["chat"]} value="a/one" onChange={onChange} />,
    );

    await screen.findByText("Alpha");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("no headings when there's no favorite, or every model is one", async () => {
    serve([A, B], { text: ["a/one", "b/two"] });
    render(
      <ProviderSelect toolModes={["chat"]} value="a/one" onChange={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it("favorites of another category don't count here", async () => {
    // "b/two" is a text model: listed as an image favorite it means nothing.
    serve([A, B], { image: ["b/two"], text: [] });
    const onChange = vi.fn();
    render(
      <ProviderSelect toolModes={["chat"]} value="" onChange={onChange} />,
    );

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("a/one", A));
  });

  it("a favorite the user switched off isn't listed", async () => {
    serve([A, B, C], { text: ["c/three"] }, { text: ["a/one", "b/two"] });
    render(
      <ProviderSelect toolModes={["chat"]} value="a/one" onChange={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    expect(screen.queryByText("Charlie")).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("marks favorites with a star", async () => {
    serve([A, B], { text: ["b/two"] });
    render(
      <ProviderSelect toolModes={["chat"]} value="a/one" onChange={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { expanded: false }));

    const bravo = screen.getByRole("option", { name: /Bravo/ });
    const alpha = screen.getByRole("option", { name: /Alpha/ });
    expect(bravo.querySelector("svg.lucide-star")).not.toBeNull();
    expect(alpha.querySelector("svg.lucide-star")).toBeNull();
  });
});
