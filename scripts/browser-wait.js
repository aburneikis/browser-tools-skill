#!/usr/bin/env node

import { connect, activePage, evalAsync, sleep } from "./lib.mjs";

const USAGE = `Usage: browser-wait.js <selector> | --text <text> | --url <substring> | --eval <js>  [--gone] [--timeout s]

Waits until the condition holds in the active tab, across navigations.
Exits 0 when it does, 1 on timeout (prints the URL, title and page text).

  <selector>       a visible element matches the CSS selector
  --text <text>    the visible page text contains <text>
  --url <substr>   the URL contains <substr>
  --eval <js>      the expression is truthy
  --gone           wait until the condition no longer holds
  --timeout <s>    default 30

Examples:
  browser-wait.js '#results'
  browser-wait.js --text 'Quote sent' --timeout 60
  browser-wait.js '.Spinner' --gone`;

const CONDITIONS = {
	"--text": (text) => `(document.body?.innerText ?? "").includes(${JSON.stringify(text)})`,
	"--url": (part) => `location.href.includes(${JSON.stringify(part)})`,
	"--eval": (js) => js,
	selector: (selector) =>
		`[...document.querySelectorAll(${JSON.stringify(selector)})].some((el) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0)`,
};

function exitWithUsage() {
	console.error(USAGE);
	process.exit(2);
}

function parseArgs(args) {
	const options = { gone: false, timeout: 30 };
	const setCondition = (kind, value) => {
		if (options.expression || !value) exitWithUsage();
		options.expression = CONDITIONS[kind](value);
		options.label = kind === "selector" ? value : `${kind} ${value}`;
	};
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--gone") options.gone = true;
		else if (args[i] === "--timeout") options.timeout = Number(args[++i]);
		else if (args[i] in CONDITIONS) setCondition(args[i], args[++i]);
		else if (args[i].startsWith("--")) exitWithUsage();
		else setCondition("selector", args[i]);
	}
	if (!options.expression || !(options.timeout > 0)) exitWithUsage();
	return options;
}

const isNavigationError = (error) => /context was destroyed|Cannot find context|detached/i.test(error.message);

const { expression, label, gone, timeout } = parseArgs(process.argv.slice(2));
const browser = await connect();
const page = await activePage(browser);
const start = Date.now();
const elapsed = () => ((Date.now() - start) / 1000).toFixed(1);

let met = false;
while (!met && Date.now() - start < timeout * 1000) {
	try {
		met = Boolean(await evalAsync(page, expression)) !== gone;
	} catch (error) {
		if (!isNavigationError(error)) {
			console.error(`✗ ${error.message}`);
			process.exit(2);
		}
	}
	if (!met) await sleep(200);
}

if (met) {
	console.log(`✓ ${label}${gone ? " gone" : ""} after ${elapsed()}s`);
} else {
	const text = await page.evaluate(() => (document.body?.innerText ?? "").replace(/\s+/g, " ").slice(0, 400)).catch(() => "?");
	console.error(`✗ timeout after ${elapsed()}s: ${label}${gone ? " still there" : ""}`);
	console.error(`  url:   ${page.url()}\n  title: ${await page.title().catch(() => "?")}\n  text:  ${text}`);
}

await browser.disconnect();
process.exit(met ? 0 : 1);
