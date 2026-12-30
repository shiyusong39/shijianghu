# 数据规范

`data/` 下全部是 JSON。目录结构固定，文件名随意：

```
data/
├── curriculum/   课标目录（篇目清单的“清单”）
├── volumes/      卷
├── chapters/     章（含关卡）
├── poems/        作品（诗、词、曲）
└── authors/      作者
```

一个文件可以放一个对象，也可以放一个对象数组。完整字段定义见 `src/core/schema.ts`，本文解释“为什么这样设计”。

## id 规则

`^[a-z0-9]+(?:-[a-z0-9]+)*]$`，全小写、连字符分词，全局唯一（关卡 id 也是全局唯一）。建议前缀标明归属：`dufu-chunwang`、`frontier-boss`。

> id 一旦发布就不要改：存档的熟练度键和关卡记录都以 id 存储，改 id 等于让玩家丢进度。

## curriculum/lists.json · 课标目录

```json
{
  "id": "yw-2022-7-9",
  "title": "义务教育语文课程标准（2022年版）优秀诗文背诵推荐篇目 · 7~9年级",
  "publisher": "中华人民共和国教育部",
  "year": 2022,
  "count": 60,
  "secondaryUrl": "https://…",
  "verification": { "status": "secondary-source", "checkedAt": "2026-12-30", "note": "…" }
}
```

- `count` 是该目录的篇目总数；作品的 `ordinal` 不能超过它，且同一目录内序号不得重复。
- 目前收录三份目录：`yw-2022-1-6`（小学 75 篇）、`yw-2022-7-9`（初中 60 篇）、`gz-2017-scq`（高中诗词曲 40 首）。

## authors/*.json · 作者

```json
{
  "id": "dufu",
  "name": "杜甫",
  "dynasty": "唐",
  "honorific": "诗圣",
  "bio": "字子美，自号少陵野老。其诗沉郁顿挫，被称为“诗史”。"
}
```

`name` 会直接出现在作者题的选项里，不同作者不能重名。

## poems/*.json · 作品

```json
{
  "id": "fanyanwen-yujiaao",
  "title": "渔家傲",
  "subtitle": "秋思",
  "tune": "渔家傲",
  "author": "fanyanwen",
  "dynasty": "北宋",
  "genre": "ci",
  "stanzas": [
    ["塞下秋来风景异", "衡阳雁去无留意", "四面边声连角起", "千嶂里", "长烟落日孤城闭"],
    ["浊酒一杯家万里", "燕然未勒归无计", "羌管悠悠霜满地", "人不寐", "将军白发征夫泪"]
  ],
  "source": { "kind": "curriculum", "list": "yw-2022-7-9", "ordinal": 27 },
  "tags": ["边塞", "词", "思乡"],
  "variants": [],
  "textVerification": {
    "status": "verified",
    "checkedAt": "…",
    "checkedAgainst": "…",
    "referenceUrl": "https://…"
  }
}
```

### stanzas

- 按阕（节）分组的二维数组；诗通常一节，词上下阕各一节。
- **一行是一个句子单元**，以逗号、句号、问号等断开，**不含标点**。校验会拒绝带标点的行。
- 接句题只在节内顺接，所以节的划分直接决定出题边界。

### genre 与 tune

`genre` 取 `shi` / `ci` / `qu`。词和曲必须填 `tune`（词牌），诗不得填。

### source · 出处（必填，三选一）

| kind         | 字段                                  | 用途                     |
| ------------ | ------------------------------------- | ------------------------ |
| `curriculum` | `list`、`ordinal`                     | 课标推荐篇目             |
| `textbook`   | `edition`、`grade`、`volume`、`unit?` | 教材课文但不在课标目录内 |
| `extra`      | `reason`                              | 课外拓展，写明入选理由   |

### textVerification · 原文核对（必填）

| status             | 含义                                           |
| ------------------ | ---------------------------------------------- |
| `verified`         | 已对照教材或官方文件逐字核对                   |
| `secondary-source` | 已对照权威站点（古诗文网、搜韵等），未对照原书 |
| `unverified`       | 尚未核对                                       |

`checkedAgainst` 写底本名称，`referenceUrl` 写可追溯的链接。**发布前所有作品都必须至少是 `secondary-source`**，`npm run validate:content -- --strict` 会强制这一点。

### variants

已知异文写在 `variants` 里，如 `{ "at": "荡胸生曾云", "alt": "荡胸生层云" }`。正文采用教材用字。

## volumes/index.json · 卷

```json
{ "id": "vol-junior", "name": "卷二 · 初中", "order": 2, "description": "…" }
```

## chapters/*.json · 章与关卡

```json
{
  "id": "dufu",
  "kind": "poet",
  "volume": "vol-junior",
  "order": 1,
  "name": "杜甫",
  "subtitle": "诗圣 · 唐",
  "summary": "…",
  "poets": ["dufu"],
  "requires": [],
  "stages": [
    {
      "id": "dufu-1",
      "name": "青年壮游",
      "period": "736年 · 齐赵",
      "intro": "…",
      "level": "junior",
      "poems": ["dufu-wangyue"],
      "modes": ["next-line"],
      "questionCount": 6,
      "timeLimitMs": 10000,
      "perfectWindowMs": 5000,
      "playerHearts": 5,
      "enemy": { "name": "齐鲁群山", "hp": 5, "attack": 1 },
      "type": "normal"
    }
  ]
}
```

### kind

- `poet`：诗人章，`poets` 只能有一位，按生平阶段分关（大家档）。
- `theme`：主题章，收录多位同题材诗人（中坚档与孤篇档）。

### requires

解锁本章所需的关卡 id 列表。不能指向本章自己的关卡。

### stages[].level

`primary` / `junior` / `senior`，仅用于界面标注。同一章内各关的学段可以不同——杜甫的小学诗和高中诗都在同一章里。

### stages[].modes

`next-line`（接下句）、`prev-line`（接上句）、`author`（辨认作者）。可以叠加。

### 数值字段（均可省略）

| 字段              | 缺省                                    | 说明                                      |
| ----------------- | --------------------------------------- | ----------------------------------------- |
| `questionCount`   | 行数 × 0.7，至少 4                      | 题目数                                    |
| `timeLimitMs`     | 10000                                   | 每题限时；长句关与对决关可放宽到 12–14 秒 |
| `perfectWindowMs` | 5000                                    | 快速答对的窗口，通常取限时的一半          |
| `playerHearts`    | 5                                       | 心血数                                    |
| `enemy`           | `{ name, hp: 题目数 × 0.7, attack: 1 }` | 敌人                                      |
| `type`            | `normal`                                | `boss` 用于对决关，界面高亮               |

校验规则：`enemy.hp` 不得超过 `questionCount`，也不得超过 `ceil(questionCount × 0.75)`。

## 熟练度键

存档里每一行的键为 `作品id:阕序号:行序号`（从 0 计），作者题为 `作品id:author`。例如 `dufu-chunwang:0:1` 表示《春望》第 2 行“城春草木深”。这也是为什么改动已有作品的行序或分节会让玩家该作品的进度错位——需要调整时请在 PR 里说明。
