#!/usr/bin/env node
/**
 * Generate the site's operator data from the pinned upstream tables.
 *
 * Writes one shard, one profile side file, one details file and one module lore file per class under `src/data`, plus a small search index and a provenance file.
 * Enemies get one index file, one details file per enemy level and their own search index, which the navbar loads after first paint.
 * Output is deterministic for a given upstream commit, so re-running an unchanged import produces no diff.
 *
 * Usage:
 *     node tools/data/import.mjs
 */

import fs from "node:fs";
import path from "node:path";

import { buildEnemyGroup, buildVariant, selectEnemies } from "./lib/enemies.mjs";
import { sortedObject, writeJson } from "./lib/json.mjs";
import { buildModuleLore, buildModules, indexModules } from "./lib/modules.mjs";
import { buildOperator, cardOf, selectOperators } from "./lib/operators.mjs";
import { buildHandbook } from "./lib/profiles.mjs";
import { SHARDS, shardFor } from "./lib/shards.mjs";
import { buildSkills } from "./lib/skills.mjs";
import { buildForms } from "./lib/skins.mjs";
import { loadTable, readLock } from "./lib/upstream.mjs";
import { writeStoryData } from "../story/build_story.mjs";

/** Where generated data is written. */
const OUT_DIR = "src/data";

/**
 * The tables the import reads. `uniequip_table` rather than `uniequip_data`, which is not localised - see PROJECT.md. `battle_equip_table` holds
 * each module stage's effects.
 */
const TABLES = [
	"character_table",
	"char_patch_table",
	"uniequip_table",
	"handbook_team_table",
	"handbook_info_table",
	"skin_table",
	"skill_table",
	"range_table",
	"battle_equip_table",
	"story_review_table",
	"chapter_table"
];

/** The enemy tables. The stats live outside `excel/`, so this one is a path under `gamedata/`. */
const ENEMY_TABLES = ["enemy_handbook_table", "levels/enemydata/enemy_database"];

/** The committed release-date snapshot `pnpm data:dates` writes. */
const DATES_PATH = "tools/data/release-dates.json";

/**
 * Read the release-date snapshot. A missing snapshot is not fatal: every date comes out null and the import says so.
 *
 * @returns {{operators: Record<string, string>, enemies: Record<string, string>, enemyDebuts: Record<string, string>}} Days by operator id and by
 * enemy id, and each enemy's debut event or chapter.
 */
function readDates() {
	if (!fs.existsSync(DATES_PATH)) {
		console.warn(`${DATES_PATH} is missing, so every release date is null. Run pnpm data:dates.`);
		return { operators: {}, enemies: {}, enemyDebuts: {} };
	}
	const snapshot = JSON.parse(fs.readFileSync(DATES_PATH, "utf8"));
	return { operators: snapshot.operators ?? {}, enemies: snapshot.enemies ?? {}, enemyDebuts: snapshot.enemyDebuts ?? {} };
}

/**
 * Build and write the enemy files: the index every card reads, one details file per head's level and the navbar's enemy search index.
 *
 * @param {object} handbook `enemy_handbook_table`.
 * @param {Record<string, Array<object>>} database `enemy_database`, keyed by enemy id.
 * @param {{enemies: Record<string, string>, enemyDebuts: Record<string, string>}} dates Days and debuts by enemy id, from the snapshot.
 * @returns {{total: number, variants: number}} The bytes written and how many variants were imported.
 */
function writeEnemies(handbook, database, dates) {
	const groups = selectEnemies(handbook).map((rows) =>
		buildEnemyGroup(
			rows.map((row) => ({
				...buildVariant(row, database[row.enemyId], handbook.raceData, handbook.levelInfoList),
				releaseDate: dates.enemies[row.enemyId] ?? null,
				debut: dates.enemyDebuts[row.enemyId] ?? null
			}))
		)
	);
	groups.sort((a, b) => a.record.sortId - b.record.sortId);
	const variants = groups.reduce((count, group) => count + group.record.variants.length, 0);
	console.log(`enemies: ${groups.length} groups, ${variants} variants`);

	let total = writeJson(
		path.join(OUT_DIR, "enemies.json"),
		groups.map((group) => group.record)
	);
	console.log(`  ${"enemies".padEnd(24)} ${String(groups.length).padStart(3)} groups     ${(total / 1024).toFixed(0).padStart(5)} KB`);

	const byLevel = new Map();
	for (const { record, details } of groups) {
		const file = `enemy-details-${record.level.toLowerCase()}`;
		byLevel.set(file, { ...byLevel.get(file), ...details });
	}
	for (const [file, details] of [...byLevel.entries()].sort()) {
		const bytes = writeJson(path.join(OUT_DIR, `${file}.json`), details);
		total += bytes;
		console.log(`  ${file.padEnd(24)} ${String(Object.keys(details).length).padStart(3)} variants   ${(bytes / 1024).toFixed(0).padStart(5)} KB`);
	}

	// Every variant is searchable by its own name. A variant carries its group's id so the result opens the group's page with it selected.
	// The head variant leaves `group` undefined, which JSON drops.
	const searchIndex = groups.flatMap(({ record }) =>
		record.variants.map((variant) => ({ id: variant.id, name: variant.name, index: variant.index, group: variant.id === record.id ? undefined : record.id }))
	);
	const indexBytes = writeJson(path.join(OUT_DIR, "enemy-search-index.json"), searchIndex);
	console.log(`  ${"enemy-search-index".padEnd(24)} ${String(searchIndex.length).padStart(3)} entries    ${(indexBytes / 1024).toFixed(0).padStart(5)} KB`);
	return { total: total + indexBytes, variants };
}

/**
 * Run the import.
 *
 * @returns {Promise<void>}
 */
async function main() {
	const lock = readLock();
	const dates = readDates();
	console.log(`upstream ${lock.repo}@${lock.sha.slice(0, 10)} (${lock.server})`);
	const [characterTable, patchTable, uniequip, teams, handbook, skins, skillTable, rangeTable, battleEquip, reviewTable, chapterTable] = await Promise.all(
		TABLES.map((name) => loadTable(name, lock))
	);
	// Stories first, so each operator's details can carry the record sets that link to them.
	const story = await writeStoryData({ lock, outDir: OUT_DIR, reviewTable, chapterTable, handbookDict: handbook.handbookDict });
	const [enemyHandbook, enemyDatabase] = await Promise.all(ENEMY_TABLES.map((name) => loadTable(name, lock)));

	const context = { subProfDict: uniequip.subProfDict, teams };
	const profileContext = { handbookDict: handbook.handbookDict };
	const forms = buildForms(skins.charSkins);
	const modulesByChar = indexModules(uniequip);

	const operators = selectOperators(characterTable, patchTable).map(([id, row]) => {
		const handbook = buildHandbook(id, profileContext);
		const record = { ...buildOperator(id, row, context), forms: forms.get(id) ?? [], releaseDate: dates.operators[id] ?? null };
		const equips = modulesByChar.get(id) ?? [];
		return {
			id,
			row,
			side: handbook.side,
			moduleLore: buildModuleLore(equips),
			record,
			details: { skills: buildSkills(row, skillTable), modules: buildModules(row, record.talents, equips, battleEquip, characterTable), ...handbook.shard, records: story.records.get(id) ?? [] }
		};
	});
	console.log(`operators: ${operators.length}`);

	const byShard = new Map(SHARDS.map((shard) => [shard.key, []]));
	for (const entry of operators) {
		byShard.get(shardFor(entry.record.professionKey).key).push(entry);
	}

	let total = 0;
	for (const shard of SHARDS) {
		const entries = byShard.get(shard.key);
		const records = entries.map((entry) => entry.record);
		const profiles = Object.fromEntries(entries.map((entry) => [entry.id, entry.side]));
		const details = Object.fromEntries(entries.map((entry) => [entry.id, entry.details]));
		// Keyed by module id rather than operator id, since the Modules tab asks for one module's story. Operators without modules add nothing.
		const moduleLore = Object.assign({}, ...entries.map((entry) => entry.moduleLore));
		const a = writeJson(path.join(OUT_DIR, `${shard.file}.json`), records);
		const b = writeJson(path.join(OUT_DIR, `${shard.profiles}.json`), profiles);
		const c = writeJson(path.join(OUT_DIR, `${shard.details}.json`), details);
		const d = writeJson(path.join(OUT_DIR, `${shard.moduleLore}.json`), moduleLore);
		total += a + b + c + d;
		console.log(
			`  ${shard.file.padEnd(24)} ${String(records.length).padStart(3)} operators  ${(a / 1024).toFixed(0).padStart(5)} KB  + profiles ${(b / 1024).toFixed(0).padStart(5)} KB  + details ${(c / 1024).toFixed(0).padStart(5)} KB  + module lore ${(d / 1024).toFixed(0).padStart(4)} KB`
		);
	}

	// The Operator Index's cards, in shard order. One small file instead of all eight shards, so the index's art can start loading sooner.
	const cards = SHARDS.flatMap((shard) => byShard.get(shard.key).map((entry) => cardOf(entry.record)));
	const cardBytes = writeJson(path.join(OUT_DIR, "operator-cards.json"), cards);
	console.log(`  ${"operator-cards".padEnd(24)} ${String(cards.length).padStart(3)} entries    ${(cardBytes / 1024).toFixed(0).padStart(5)} KB`);

	// The navbar renders on every route, so its index carries only what a search result needs to show and open.
	const searchIndex = operators.map(({ record }) => ({ id: record.id, name: record.name, rarity: record.rarity, profession: record.profession }));
	const indexBytes = writeJson(path.join(OUT_DIR, "search-index.json"), searchIndex);
	console.log(`  ${"search-index".padEnd(24)} ${String(searchIndex.length).padStart(3)} entries    ${(indexBytes / 1024).toFixed(0).padStart(5)} KB`);

	// Every range shape once, as [row, col] tiles. Records carry only range ids, so the tiles are not repeated per operator.
	const ranges = sortedObject(Object.fromEntries(Object.entries(rangeTable).map(([id, range]) => [id, range.grids.map((grid) => [grid.row, grid.col])])));
	const rangeBytes = writeJson(path.join(OUT_DIR, "ranges.json"), ranges);
	console.log(`  ${"ranges".padEnd(24)} ${String(Object.keys(ranges).length).padStart(3)} shapes     ${(rangeBytes / 1024).toFixed(0).padStart(5)} KB`);

	const enemyBytes = writeEnemies(enemyHandbook, enemyDatabase, dates);
	const upstreamBytes = writeJson(path.join(OUT_DIR, "upstream.json"), {
		repo: lock.repo,
		server: lock.server,
		sha: lock.sha,
		operators: operators.length,
		enemies: enemyBytes.variants
	});
	const unknownList = [...story.unknown.entries()].sort(([, a], [, b]) => b - a).map(([name, count]) => `${name} x${count}`);
	console.log(
		`  ${"story".padEnd(24)} ${String(story.stories).padStart(4)} stories in ${story.groups} groups  ${(story.bytes / 1048576).toFixed(1)} MB, ${story.missing.length} scripts missing upstream`
	);
	console.log(`  ${"story commands".padEnd(24)} unknown: ${unknownList.join(", ") || "none"}`);
	console.log(`total written: ${((total + indexBytes + rangeBytes + enemyBytes.total + upstreamBytes + story.bytes) / 1048576).toFixed(2)} MB`);
}

await main();
