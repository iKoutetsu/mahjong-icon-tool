# Davinci Skills (Claude Code)

用 Claude Code 打开 `mahjong-icon-tool/` 目录，即可使用 Davinci 图像工具。

> 来源：`davinciskill_2026_04_24`（2026-04-24 版）。
> **警告**：`settings.local.json` 含真实 API Key，已加入 `.gitignore`，请勿直接提交。

## 配置 API Key

把 `.claude/settings.local.example.json` 复制为 `.claude/settings.local.json`，填入自己的 Davinci API Key：

```json
{
  "env": {
    "DAVINCI_SPWD": "davinci_xxxxxxxxxxxx"
  }
}
```

> **Mac 用户看不到 `.claude` 文件夹？** 在 Finder 中按 `Cmd + Shift + .` 显示隐藏文件；或终端运行 `open .claude/settings.local.json`。

## 使用

在 Claude Code 中输入 `/davinci-gen`，描述需求，自动路由到最合适的工具：

| Skill | 用途 |
|-------|------|
| `/davinci-gen` | 智能入口，自动路由 |
| `/davinci-txt2img` | 文生图（即梦 V3.1） |
| `/davinci-jimeng-v40` | 文生图（即梦 V4.0，4K + 参考图） |
| `/davinci-doubao-v5` | 文生图（豆包 V5.0） |
| `/davinci-gpt-image` | 文生图（透明背景） |
| `/davinci-nano-banana` | 图片编辑 / 风格迁移 |
| `/davinci-qwen-angles-multi` | 多角度生成（产品多视角） |
| `/davinci-stylize` | 风格化（预设风格模板） |
| `/davinci-remove-bg` | 抠图 |
| `/davinci-remove-watermark` | 去水印 |
| `/davinci-kuotu-bg` | 扩图 |
| `/davinci-upscale` | 高清放大 |
| `/davinci-hd-redraw` | 高清重绘（4K，Beta） |

生成图片默认输出到 `./davinci_output/`（已加入 `.gitignore`）。

## 目录结构

```
.claude/
├── README.md                       # 本文件
├── settings.local.example.json     # API Key 模板（入库）
├── settings.local.json             # 真实 API Key（已 gitignore）
└── skills/
    ├── _common.md                  # 所有 skill 共用的 API 调用规范
    ├── davinci-gen/                # 智能入口
    ├── davinci-stylize/            # 风格化
    ├── davinci-qwen-angles-multi/  # 多角度生成
    ├── txt2img/                    # 文生图
    ├── image-editing/              # 图片编辑
    └── tools/                      # 抠图 / 去水印 / 扩图 / 放大 / 重绘
```
