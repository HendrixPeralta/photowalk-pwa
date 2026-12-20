import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableUsageForTests, enqueueUsage, flushUsage, readUsageQueue, startUsage, track, USAGE_QUEUE_KEY } from "./usage";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  enableUsageForTests(null);
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const sentBodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).events);

describe("usage", () => {
  it("notes nothing unless it's on", () => {
    track("view", "album");
    expect(readUsageQueue()).toEqual([]);
  });

  it("refuses names that aren't screen.thing", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    enqueueUsage("Open Album");
    expect(readUsageQueue()).toEqual([]);
  });

  it("sends in batches of 100, oldest first, and empties the queue", async () => {
    for (let i = 0; i < 150; i++) enqueueUsage("view", String(i), 1000 + i);
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await flushUsage()).toBe(150);
    const [first, second] = sentBodies();
    expect(first).toHaveLength(100);
    expect(first[0]).toEqual({ name: "view", detail: "0", at: 1000 });
    expect(second).toHaveLength(50);
    expect(localStorage.getItem(USAGE_QUEUE_KEY)).toBeNull();
  });

  it("keeps the queue when the request doesn't get through, and drops what the server turned away", async () => {
    enqueueUsage("view", "album", 1000);
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    expect(await flushUsage()).toBe(0);
    expect(readUsageQueue()).toHaveLength(1);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await flushUsage();
    expect(readUsageQueue()).toHaveLength(1);

    fetchMock.mockResolvedValueOnce(Response.json({ error: "signed_out" }, { status: 401 }));
    expect(await flushUsage()).toBe(0);
    expect(readUsageQueue()).toEqual([]);
  });

  it("notes the open, taps on marked buttons, and the value picked in a marked list", () => {
    enableUsageForTests(true);
    fetchMock.mockReturnValue(new Promise(() => {}));
    const stop = startUsage();
    document.body.innerHTML = `
      <button data-track="analysis.scope:waveform"><span>Waveform</span></button>
      <button data-track="album.delete" disabled>Delete</button>
      <button>Not marked</button>
      <select data-track="analysis.guide"><option value="thirds">Thirds</option><option value="golden">Golden</option></select>
      <input type="checkbox" data-track="settings.reminders">`;
    document.querySelector("span")!.click();
    document.querySelectorAll("button")[1].click();
    document.querySelectorAll("button")[2].click();
    const select = document.querySelector("select")!;
    select.click();
    select.value = "golden";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector<HTMLInputElement>("input")!.click();
    stop();

    expect(readUsageQueue().map(({ name, detail }) => [name, detail])).toEqual([
      ["app.open", "browser"],
      ["analysis.scope", "waveform"],
      ["analysis.guide", "golden"],
      ["settings.reminders", "on"],
    ]);
  });
});
