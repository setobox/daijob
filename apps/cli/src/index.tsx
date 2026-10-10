#!/usr/bin/env node
import { render, Text } from "ink";
const help = "DAIJOB — 个人职业资料与 Markdown 简历定制\n\n用法：daijob [--help] [--version]\n";
if (process.argv.includes("--help")) process.stdout.write(help);
else if (process.argv.includes("--version")) process.stdout.write("0.1.0\n");
else if (!process.stdin.isTTY || !process.stdout.isTTY) process.stdout.write(help);
else await render(<Text>DAIJOB · CLI 骨架已就绪。按 Ctrl+C 退出。</Text>).waitUntilExit();
