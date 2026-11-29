import test from "node:test";
import assert from "node:assert/strict";
import { TitleIndex } from "../src/titles.ts";

// 卡片与引用它的项目文档有不同的对象身份，但共享一份正文。
test("共享正文的标题和小标题不引用自身，独立同名内容仍可匹配", () => {
  const index = new TitleIndex();
  const allowed = new Set(["article", "document"]);
  const source = { kind: "card", id: "card", contentRef: "shared-body" };
  const owner = {
    kind: "document",
    id: "doc",
    contentRef: source.contentRef,
    title: "缓存机制",
    tags: [],
    createdAt: 1,
  };
  const targets = [
    owner,
    {
      ...owner,
      heading: { text: "失效策略", level: 2, path: "0", block: 0 },
    },
  ];
  index.update(owner, targets);
  assert.deepEqual(index.match("缓存机制，失效策略", source, allowed, "reference", true), []);
  assert.deepEqual(index.candidates("缓存机制", source, allowed), []);
  assert.deepEqual(index.candidates("失效策略", source, allowed), []);

  const independent = { ...owner, kind: "article", id: "other", contentRef: "independent-body" };
  index.update(independent, [independent]);
  assert.deepEqual(index.candidates("缓存机制", source, allowed), [independent]);
  assert.deepEqual(
    index.match("缓存机制", source, allowed, "reference", true).map(hit => hit.key),
    ["缓存机制"]
  );
  // 只更换正文也必须刷新索引，不能沿用旧的共享身份。
  assert.equal(
    index.update(
      owner,
      targets.map(target => ({ ...target, contentRef: "new-body" }))
    ),
    true
  );
  assert.equal(index.candidates("失效策略", source, allowed)[0]?.id, owner.id);
});

test("同名目标排除自身，较长标题退役后能匹配剩下的短标题", () => {
  const index = new TitleIndex(),
    source = { kind: "article", id: "1" },
    allowed = new Set(["article", "document"]);
  const put = (kind, id, title) => {
    const row = { kind, id, title, createdAt: 1, tags: [] };
    index.update(row, [row]);
  };
  put("article", "1", "间隔");
  put("document", "1", "间隔");
  put("article", "2", "间隔重复");
  const match = () => index.match("📝间隔重复", source, allowed, "reference", true);
  assert.deepEqual(match(), [{ start: 2, end: 6, appearance: "reference", key: "间隔重复" }]);
  put("article", "2", "复习");
  assert.deepEqual(
    match().map(x => x.key),
    ["间隔"]
  );
  assert.deepEqual(
    index.candidates("间隔", source, allowed).map(x => x.kind),
    ["document"]
  );
  index.update({ kind: "document", id: "1" }, []);
  assert.deepEqual(match(), []);
});
test("英文单词边界可以关闭，来源范围也适用于候选查找", () => {
  const index = new TitleIndex(),
    target = { kind: "article", id: "1", title: "API", createdAt: 1, tags: [] };
  index.update(target, [target]);
  const source = { kind: "card", id: "1" };
  const match = (allowed, words) =>
    index.match("myAPI API文", source, new Set(allowed), "marker", words).map(x => x.start);
  assert.deepEqual(match(["article"], true), [6]);
  assert.deepEqual(match(["article"], false), [2, 6]);
  assert.deepEqual(match(["document"], false), []);
});

test("同一篇的内容标题和不同小节可以同名，更新后只保留仍存在的候选", async () => {
  const { readHeadings } = await import("../src/headings.ts");
  const header = (level, children) => ({ type: "header", level, children });
  const nodes = [
    { type: "paragraph", children: [{ text: "术语" }] },
    header(2, [{ text: "术" }, { text: "语", bold: true }]),
    header(1, [{ text: "不收录" }]),
    { type: "blockquote", children: [header(6, [{ text: "术语" }])] },
  ];
  const index = new TitleIndex(),
    owner = { kind: "article", id: "a", title: "术语", tags: [], createdAt: 1 };
  const headings = readHeadings(nodes, [2, 6]);
  index.update(owner, [owner, ...headings.map(heading => ({ ...owner, heading }))]);
  const choices = () =>
    index.candidates("术语", { kind: "document", id: "other" }, new Set(["article"]));
  assert.deepEqual(
    choices().map(t => t.heading?.block),
    [undefined, 1, 3]
  );
  assert.deepEqual(
    choices().map(t => t.heading?.level),
    [undefined, 2, 6]
  );
  assert.equal(
    index.match("不收录", { kind: "card", id: "c" }, new Set(["article"]), "reference", false)
      .length,
    0
  );
  index.update(owner, [{ ...owner, heading: headings[1] }]);
  assert.deepEqual(
    choices().map(t => t.heading?.path),
    ["3.0"]
  );
});
