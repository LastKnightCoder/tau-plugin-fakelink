import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../src/runtime.ts", import.meta.url))],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
});
const { FakeLink } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
);

// 宿主的装饰请求只有对象类型和 ID，正文身份必须从数据接口读取。
test("装饰、预览和点击按来源的最新正文身份排除自身", async () => {
  for (const kind of ["card", "article", "document"]) {
    const controller = new AbortController();
    const source = { kind, id: "source" };
    const sourceRow = { contentRef: "shared-body" };
    const shared = {
      id: "shared",
      title: "缓存机制",
      contentRef: "shared-body",
      tags: [],
      createdAt: 1,
    };
    const independent = { ...shared, id: "independent", contentRef: "independent-body" };
    let provider;
    const opened = [];
    const data = Object.fromEntries(
      ["card", "article", "document"].map(type => [
        `${type}s`,
        {
          query: async () => ({
            items: type === "article" ? [independent] : type === "document" ? [shared] : [],
          }),
          get: async id => {
            if (id === source.id && type === kind) return sourceRow;
            if (id === shared.id && type === "document") return shared;
            if (id === independent.id && type === "article") return independent;
            return null;
          },
        },
      ])
    );
    const runtime = new FakeLink(
      {
        signal: controller.signal,
        data,
        permissions: { query: async () => "granted", request: async () => true },
        textDecorations: {
          register: async value => {
            provider = value;
            return { invalidate: () => undefined, dispose: () => undefined };
          },
        },
        i18n: { t: key => key },
        app: { open: async ref => opened.push(ref) },
      },
      {
        matchTitle: true,
        matchBody: false,
        headingLevels: [],
        bodyTargets: [],
        targets: ["article", "document"],
        sources: [kind],
        appearance: "reference",
        wordBoundaries: true,
      }
    );
    await runtime.rebuild();
    const decorations = await provider.getDecorations(
      { source, text: "缓存机制" },
      controller.signal
    );
    assert.deepEqual(
      (await runtime.candidates("缓存机制", source)).map(target => target.id),
      [independent.id]
    );
    const action = { source, key: decorations[0].key };
    assert.deepEqual(await provider.getPreview(action, controller.signal), {
      ref: { kind: "article", id: independent.id },
    });
    await provider.onActivate(action);
    assert.deepEqual(opened, [{ kind: "article", id: independent.id }]);

    sourceRow.contentRef = independent.contentRef;
    assert.deepEqual(await provider.getPreview(action, controller.signal), {
      ref: { kind: "document", id: shared.id },
    });
    await provider.onActivate(action);
    assert.deepEqual(opened.at(-1), { kind: "document", id: shared.id });
    controller.abort();
  }
});
