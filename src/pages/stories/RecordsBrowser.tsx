import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent, RefObject } from "react";

import { Box, Button, ButtonBase, Chip, TextField, Typography, useMediaQuery } from "@mui/material";
import type { SxProps, Theme } from "@mui/material";
import { Link } from "react-router-dom";
import presence from "virtual:asset-presence";

import { LoadError, isTextTarget } from "archive-kit";

import { hasIllustration, hasPortrait, illustrationUrl, portraitUrl } from "../../lib/assets.js";
import { searchIndex } from "../../lib/data.js";
import { CHIP_SELECTED_SX, CHIP_UNSELECTED_SX } from "../../lib/layout.js";
import { storyPath } from "../../lib/routes.js";
import { groupNameRepeats, loadStoryGroup, storyTitle } from "../../lib/story.js";
import type { StoryGroup, StoryIndex } from "../../types/story.js";
import { filterOperators, pickSkinKey, recordOperators } from "./records.js";
import type { RecordOperator } from "./records.js";

/** The classes, in the game's order, for the class filter. */
const CLASSES = ["Vanguard", "Guard", "Defender", "Sniper", "Caster", "Medic", "Supporter", "Specialist"];

/** The star counts, highest first, for the rarity filter. */
const RARITIES = [6, 5, 4, 3, 2, 1];

/** The height of one operator's row in the list, in pixels. */
const ROW_HEIGHT = 52;

/** Every operator's published illustration variants, which the background art is picked from. */
const ILLUSTRATION_VARIANTS = presence.variants.illustrations ?? {};

/** The whole tab: the list on the left and the selected operator on the right, above the tab bar. */
const BROWSER_SX: SxProps<Theme> = { position: "absolute", inset: "0 0 64px 0", display: "flex", zIndex: 2 };

/** The list column: search and filters over the scrolling names and the A-Z jump. */
const LIST_SX: SxProps<Theme> = {
	width: { xs: "100%", md: 360 },
	flex: "none",
	display: "flex",
	flexDirection: "column",
	borderRight: { md: "1px solid #2a303c" },
	background: "rgba(0,0,0,0.35)"
};

/**
 * The scrolling list and everything in it. The rows are plain elements styled once here by class, not MUI components with their own `sx`: 319
 * rows of five styled components each made the tab take about half a second to appear.
 */
const NAMES_SX: SxProps<Theme> = {
	flex: 1,
	overflowY: "auto",
	p: "0 8px 12px 14px",
	scrollbarWidth: { md: "none" },
	"&::-webkit-scrollbar": { display: { md: "none" } },
	// A letter's heading, pinned while its names scroll past.
	"& .records-letter": {
		position: "sticky",
		top: 0,
		zIndex: 1,
		background: "rgba(13,15,20,0.96)",
		py: 0.5,
		fontFamily: "Georgia, serif",
		fontStyle: "italic",
		fontWeight: 700,
		fontSize: 16,
		borderBottom: "1px solid #2a303c"
	},
	// One operator's row, and the selected one. Every row is the same height, so the browser can skip laying out and painting the ones out of
	// view without the letter jump landing in the wrong place.
	"& .records-row": {
		contentVisibility: "auto",
		containIntrinsicSize: `auto ${ROW_HEIGHT}px`,
		height: ROW_HEIGHT,
		display: "grid",
		gridTemplateColumns: "40px 1fr auto",
		gap: 1.25,
		alignItems: "center",
		width: "100%",
		textAlign: "left",
		px: 0.75,
		py: 0.6,
		border: 0,
		borderRadius: 1,
		background: "transparent",
		color: "inherit",
		font: "inherit",
		cursor: "pointer",
		"&:hover": { background: "rgba(255,255,255,0.05)" },
		"&:focus-visible": { outline: "2px solid #1e9bd7", outlineOffset: -2 }
	},
	"& .records-row[aria-current='true']": { background: "rgba(30,155,215,0.18)", boxShadow: "inset 3px 0 #1e9bd7" },
	// A row's small portrait, cropped to the face.
	"& .records-thumb": { display: "block", width: 40, height: 40, objectFit: "cover", objectPosition: "top", borderRadius: 1, background: "#1b202a" },
	"& .records-name": { display: "block", fontSize: "1rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
	"& .records-meta": { display: "block", fontSize: "0.75rem", color: "text.secondary" },
	"& .records-stars": { color: "#f0c36a" }
};

/** The selected operator beside the list. */
const DETAIL_SX: SxProps<Theme> = { flex: 1, position: "relative", overflow: "hidden", minHeight: 0 };

/** The selected operator on a phone, slid in over the list. */
const DETAIL_OVER_SX: SxProps<Theme> = {
	position: "absolute",
	inset: 0,
	zIndex: 2,
	overflow: "hidden",
	background: "#0d0f14",
	animation: "recordDetailIn 0.25s ease-out",
	"@keyframes recordDetailIn": { from: { transform: "translateX(100%)" }, to: { transform: "none" } }
};

/** The background art, slid right so its right quarter is cut off and the operator stands clear of the text. */
const SKIN_SX: SxProps<Theme> = {
	position: "absolute",
	top: 0,
	left: "25%",
	width: "100%",
	height: "100%",
	objectFit: "cover",
	objectPosition: "center 20%",
	filter: "brightness(0.55)",
	// Soft left, top and bottom edges, so the art melts into the page rather than ending in a hard line. The right edge is cut off by the pane.
	maskImage: "linear-gradient(to right, transparent, #000 18%), linear-gradient(to bottom, transparent, #000 8%, #000 86%, transparent)",
	maskComposite: "intersect",
	animation: "recordSkinIn 0.5s ease-out",
	"@keyframes recordSkinIn": { from: { opacity: 0 }, to: { opacity: 1 } }
};

/** The dark fade over the left of the art, so the text stays readable. */
const SHADE_SX: SxProps<Theme> = { position: "absolute", inset: 0, background: "linear-gradient(to right, rgba(13,15,20,0.95) 0%, rgba(13,15,20,0.75) 38%, transparent 70%)" };

/** One record set's card. */
const SET_SX: SxProps<Theme> = { background: "rgba(0,0,0,0.6)", border: "1px solid #2a303c", borderLeft: "3px solid #1e9bd7", borderRadius: 1, p: "12px 14px", mb: 1.5 };

/** One story's row in a set. */
const STORY_SX: SxProps<Theme> = {
	display: "grid",
	gridTemplateColumns: "1fr auto",
	gap: 1,
	alignItems: "center",
	py: 0.75,
	borderTop: "1px solid rgba(255,255,255,0.06)",
	"&:first-child": { borderTop: "none" },
	color: "inherit",
	textDecoration: "none",
	"&:hover": { color: "primary.main" }
};

/**
 * A star count as stars.
 *
 * @param rarity The star count.
 * @returns The stars.
 */
function stars(rarity: number): string {
	return "★".repeat(rarity);
}

/**
 * A set with one value added, or removed when it is already there.
 *
 * @param set The set.
 * @param value The value to flip.
 * @returns A new set.
 */
function toggled<T>(set: ReadonlySet<T>, value: T): ReadonlySet<T> {
	const next = new Set(set);
	if (next.has(value)) {
		next.delete(value);
	} else {
		next.add(value);
	}
	return next;
}

/**
 * The art behind an operator: a random outfit, else elite art, else the base art.
 *
 * @param id The operator id.
 * @returns The URL, or null when the operator has no illustration.
 */
function skinUrl(id: string): string | null {
	const key = pickSkinKey(ILLUSTRATION_VARIANTS[id] ?? [], Math.random);
	if (key !== null) {
		return illustrationUrl(id, key);
	}
	return hasIllustration(id) ? illustrationUrl(id) : null;
}

/** Props for RecordDetail. */
interface RecordDetailProps {
	/** The operator to show. */
	operator: RecordOperator;
	/** Called by the Back button, or null to sit beside the list with no Back button. When given, the pane covers the list instead. */
	onBack: (() => void) | null;
}

/**
 * The selected operator: a random outfit behind them, their stars, class and name, and each record set with its stories linking into the
 * player. The parent keys it on the operator, so each pick draws a fresh outfit and loads that operator's sets. On a phone it covers the list,
 * with a Back button.
 *
 * @param props Component props.
 * @returns The detail pane.
 */
const RecordDetail = memo(function RecordDetail({ operator, onBack }: RecordDetailProps) {
	const [groups, setGroups] = useState<StoryGroup[] | null>(null);
	const [error, setError] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const art = useMemo(() => skinUrl(operator.id), [operator.id]);

	useEffect(() => {
		let active = true;
		setError(false);
		Promise.all(operator.sets.map((set) => loadStoryGroup(set.group))).then(
			(loaded) => active && setGroups(loaded),
			() => active && setError(true)
		);
		return () => {
			active = false;
		};
	}, [operator.sets, attempt]);

	const titled = useMemo(() => new Set((groups ?? []).filter((group) => !groupNameRepeats(group)).map((group) => group.id)), [groups]);

	const sets = operator.sets.length;
	return (
		<Box sx={onBack ? DETAIL_OVER_SX : DETAIL_SX}>
			{art ? <Box component="img" src={art} alt="" sx={SKIN_SX} /> : null}
			<Box sx={SHADE_SX} />
			<Box sx={{ position: "relative", height: "100%", overflowY: "auto", p: { xs: 2.5, md: "32px 36px" } }}>
				<Box sx={{ width: { xs: "100%", md: "60%" } }}>
					{onBack ? (
						<Button size="small" onClick={onBack} sx={{ ml: -1, mb: 1 }}>
							&#8249; Back
						</Button>
					) : null}
					<Typography sx={{ color: "#f0c36a" }}>
						{stars(operator.rarity)}{" "}
						<Box component="span" sx={{ color: "text.secondary" }}>
							{operator.profession}
						</Box>
					</Typography>
					<Typography component="h2" sx={{ fontSize: { xs: 26, md: 34 }, fontWeight: 700, lineHeight: 1.2 }}>
						{operator.name}
					</Typography>
					<Typography color="text.secondary" sx={{ mb: 1.5 }}>
						{sets} record {sets === 1 ? "set" : "sets"}
					</Typography>
					{error ? <LoadError what="these record stories" onRetry={() => setAttempt((value) => value + 1)} /> : null}
					{(groups ?? []).map((group) => (
						<Box key={group.id} sx={SET_SX}>
							{titled.has(group.id) ? (
								<Typography component="h3" sx={{ fontSize: 16, fontWeight: 600, mb: 0.5 }}>
									{group.name}
								</Typography>
							) : null}
							{group.stories.map((story) => (
								<Box key={story.id} component={Link} to={storyPath(group, story.id)} sx={STORY_SX}>
									<Typography>{storyTitle(story)}</Typography>
									<Typography variant="caption" sx={{ border: "1px solid #2a303c", borderRadius: 1, px: 0.75, color: "text.secondary" }}>
										{story.tag}
									</Typography>
								</Box>
							))}
						</Box>
					))}
				</Box>
			</Box>
		</Box>
	);
});

/** Props for LetterRail. */
interface LetterRailProps {
	/** The scrolling list, whose children are one `[data-section]` per letter. */
	list: RefObject<HTMLDivElement | null>;
	/** Every letter the rail shows, including ones the filters leave empty. */
	letters: string[];
	/** The operators the filters leave, by letter. A letter missing here is dimmed. */
	available: ReadonlyMap<string, RecordOperator[]>;
}

/**
 * The A-Z jump beside the records list. It lights the letter whose heading is pinned at the top of the list, with one box that slides between
 * letters. A click glides the list to a letter and a drag jumps straight to each letter passed over. The last few letters can never scroll to
 * the top, so a letter the reader jumps to stays lit until they scroll by hand. It owns the lit letter so a change repaints only the rail, not
 * the hundreds of rows.
 *
 * @param props Component props.
 * @returns The rail.
 */
const LetterRail = memo(function LetterRail({ list, letters, available }: LetterRailProps) {
	const [current, setCurrent] = useState<string | null>(null);
	const indicator = useRef<HTMLDivElement>(null);
	const jumped = useRef<{ letter: string; top: number; gliding: boolean } | null>(null);
	const pressed = useRef<{ letter: string | undefined; dragged: boolean } | null>(null);
	const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

	useEffect(() => {
		const element = list.current;
		if (!element) {
			return;
		}
		// A filter change moves every section, so an earlier jump no longer says where the reader is.
		jumped.current = null;
		let settle: ReturnType<typeof setTimeout> | undefined;
		const onScroll = () => {
			const jump = jumped.current;
			if (jump?.gliding) {
				// A glide fires scroll events all the way down. Judge where the list ended up only once they stop.
				clearTimeout(settle);
				settle = setTimeout(() => {
					jump.gliding = false;
					onScroll();
				}, 150);
			} else if (jump && Math.abs(jump.top - element.scrollTop) > 1) {
				jumped.current = null;
			}
			let letter = jumped.current?.letter ?? null;
			if (!letter) {
				// The section, not its sticky heading, since a pinned heading reports where it is pinned rather than where it starts.
				for (const section of element.querySelectorAll<HTMLElement>("[data-section]")) {
					if (section.offsetTop - element.offsetTop > element.scrollTop + 1) {
						break;
					}
					letter = section.dataset.section ?? null;
				}
			}
			setCurrent(letter);
		};
		onScroll();
		element.addEventListener("scroll", onScroll, { passive: true });
		return () => {
			clearTimeout(settle);
			element.removeEventListener("scroll", onScroll);
		};
	}, [list, available]);

	// The box sits behind the lit letter. The letters spread to the rail's height, so it moves again when the rail resizes.
	useLayoutEffect(() => {
		const box = indicator.current;
		const rail = box?.parentElement;
		if (!box || !rail || !current) {
			return;
		}
		const place = () => {
			const button = rail.querySelector<HTMLElement>(`[data-jump="${current}"]`);
			if (button) {
				box.style.height = `${button.offsetHeight}px`;
				box.style.transform = `translateY(${button.offsetTop}px)`;
			}
		};
		place();
		const observer = new ResizeObserver(place);
		observer.observe(rail);
		return () => observer.disconnect();
	}, [current]);

	/**
	 * Scroll the list to a letter's section and light that letter.
	 *
	 * @param letter The letter.
	 * @param smooth Whether the list glides there rather than jumping.
	 */
	const jumpTo = (letter: string, smooth: boolean) => {
		const element = list.current;
		const section = element?.querySelector(`[data-section="${letter}"]`);
		if (element && section instanceof HTMLElement) {
			// Where the scroll will stop, since the last sections cannot reach the top.
			const top = Math.min(section.offsetTop - element.offsetTop, element.scrollHeight - element.clientHeight);
			const gliding = smooth && !reduceMotion && Math.abs(top - element.scrollTop) > 1;
			jumped.current = { letter, top, gliding };
			element.scrollTo({ top, behavior: gliding ? "smooth" : "instant" });
			setCurrent(letter);
		}
	};

	/**
	 * The letter under the pointer, read across the rail's middle so a pointer at its edge still counts.
	 *
	 * @param event The pointer event.
	 * @returns The letter, or undefined between letters.
	 */
	const letterAt = (event: PointerEvent<HTMLElement>) => {
		const bar = event.currentTarget.getBoundingClientRect();
		return document.elementFromPoint(bar.left + bar.width / 2, event.clientY)?.closest<HTMLElement>("[data-jump]")?.dataset.jump;
	};

	// The rail captures the pointer, so a click lands on the rail rather than a letter. A press and release glides to the letter pressed. Dragging
	// to another letter jumps straight to each one passed over, like a phone's contact list, so the list keeps up with the pointer.
	return (
		<Box
			onPointerDown={(event) => {
				event.currentTarget.setPointerCapture(event.pointerId);
				pressed.current = { letter: letterAt(event), dragged: false };
			}}
			onPointerMove={(event) => {
				const press = pressed.current;
				const letter = event.currentTarget.hasPointerCapture(event.pointerId) ? letterAt(event) : undefined;
				if (press && letter && letter !== press.letter) {
					pressed.current = { letter, dragged: true };
					jumpTo(letter, false);
				}
			}}
			onPointerUp={() => {
				if (pressed.current?.letter && !pressed.current.dragged) {
					jumpTo(pressed.current.letter, true);
				}
				pressed.current = null;
			}}
			onPointerCancel={() => {
				pressed.current = null;
			}}
			sx={{
				position: "relative",
				display: "flex",
				flexDirection: "column",
				justifyContent: "space-between",
				py: 1,
				width: 26,
				flex: "none",
				touchAction: "none",
				userSelect: "none",
				cursor: "pointer"
			}}
		>
			<Box
				ref={indicator}
				sx={{
					position: "absolute",
					top: 0,
					left: 0,
					right: 0,
					opacity: current ? 1 : 0,
					borderRadius: 0.5,
					background: "rgba(30,155,215,0.35)",
					transition: reduceMotion ? "none" : "transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)"
				}}
			/>
			{letters.map((letter) => (
				<ButtonBase
					key={letter}
					data-jump={letter}
					disabled={!available.has(letter)}
					// Only the keyboard reaches here, since the rail captures the pointer.
					onClick={() => jumpTo(letter, true)}
					sx={{
						fontSize: 12,
						color: current === letter ? "#fff" : "text.secondary",
						transition: reduceMotion ? "none" : "color 180ms",
						borderRadius: 0.5,
						"&.Mui-disabled": { opacity: 0.25 },
						"&:hover": { color: "#fff" }
					}}
				>
					{letter}
				</ButtonBase>
			))}
		</Box>
	);
});

/** Props for RecordsBrowser. */
interface RecordsBrowserProps {
	/** The story index, whose record sets list the operators. */
	index: StoryIndex;
	/** The record set the address names, which selects its operator, or null for the first operator in the list. */
	selectedGroup: string | null;
	/** Called with an operator's first record set when the reader selects them, so the address follows, or with null to close them on a phone. */
	onSelect: (group: string | null) => void;
}

/**
 * The Operator Records tab: a searchable, filterable list of every operator with record stories, grouped by the letter their name starts with,
 * beside the selected operator's record sets. The arrow keys move through the list as it is filtered. On a phone the list takes the whole tab,
 * its filters fold behind a button, and a picked operator slides over it.
 *
 * @param props Component props.
 * @returns The tab.
 */
function RecordsBrowser({ index, selectedGroup, onSelect }: RecordsBrowserProps) {
	const [query, setQuery] = useState("");
	const [classes, setClasses] = useState<ReadonlySet<string>>(new Set());
	const [rarities, setRarities] = useState<ReadonlySet<number>>(new Set());
	const [filtersOpen, setFiltersOpen] = useState(false);
	const list = useRef<HTMLDivElement>(null);
	const narrow = useMediaQuery((theme: Theme) => theme.breakpoints.down("md"));

	const operators = useMemo(() => recordOperators(index.records, searchIndex), [index]);
	const visible = useMemo(() => filterOperators(operators, { query, classes, rarities }), [operators, query, classes, rarities]);
	const byLetter = useMemo(() => {
		const letters = new Map<string, RecordOperator[]>();
		for (const operator of visible) {
			const group = letters.get(operator.letter);
			if (group) {
				group.push(operator);
			} else {
				letters.set(operator.letter, [operator]);
			}
		}
		return letters;
	}, [visible]);
	const allLetters = useMemo(() => [...new Set(operators.map((operator) => operator.letter))], [operators]);
	const selected = (selectedGroup ? operators.find((operator) => operator.sets.some((set) => set.group === selectedGroup)) : undefined) ?? visible[0];
	// A phone shows the list alone until an operator is picked, rather than covering it with the first one.
	const shown = narrow && !selectedGroup ? undefined : selected;
	const filterCount = classes.size + rarities.size;
	const back = useCallback(() => onSelect(null), [onSelect]);

	// The arrow keys step through the list as filtered, except while typing in the search box.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (isTextTarget(event.target) || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) {
				return;
			}
			event.preventDefault();
			const position = selected ? visible.indexOf(selected) : -1;
			const next = visible[Math.min(visible.length - 1, Math.max(0, position + (event.key === "ArrowDown" ? 1 : -1)))];
			if (next?.sets[0]) {
				onSelect(next.sets[0].group);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [visible, selected, onSelect]);

	// Keep the selected row in view as the arrow keys or an address move it. With nothing selected yet the first row already shows, and scrolling
	// to it would lay out the whole list for nothing.
	useEffect(() => {
		if (selectedGroup) {
			list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
		}
	}, [selectedGroup]);

	return (
		<Box sx={BROWSER_SX}>
			<Box sx={LIST_SX}>
				<Box sx={{ p: "14px 14px 10px", display: "grid", gap: 1, borderBottom: "1px solid #2a303c" }}>
					<Box sx={{ display: "flex", gap: 1 }}>
						<TextField
							size="small"
							placeholder={`Search ${operators.length} operators...`}
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							slotProps={{ htmlInput: { "aria-label": "Search operators" } }}
							sx={{ flex: 1 }}
						/>
						{narrow ? (
							<Button variant={filterCount ? "contained" : "outlined"} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((value) => !value)} sx={{ flex: "none" }}>
								Filters{filterCount ? ` (${filterCount})` : ""}
							</Button>
						) : null}
					</Box>
					{narrow && !filtersOpen ? null : (
						<>
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
								{CLASSES.map((name) => (
									<Chip
										key={name}
										size="small"
										label={name}
										clickable
										onClick={() => setClasses((value) => toggled(value, name))}
										sx={classes.has(name) ? CHIP_SELECTED_SX : CHIP_UNSELECTED_SX}
									/>
								))}
							</Box>
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
								{RARITIES.map((rarity) => (
									<Chip
										key={rarity}
										size="small"
										label={`${rarity}★`}
										clickable
										onClick={() => setRarities((value) => toggled(value, rarity))}
										sx={rarities.has(rarity) ? CHIP_SELECTED_SX : CHIP_UNSELECTED_SX}
									/>
								))}
							</Box>
						</>
					)}
				</Box>
				<Box sx={{ flex: 1, display: "flex", minHeight: 0 }}>
					<Box ref={list} sx={NAMES_SX}>
						{visible.length === 0 ? <Typography sx={{ color: "text.secondary", p: 2 }}>No operator matches.</Typography> : null}
						{[...byLetter].map(([letter, group]) => (
							<div key={letter} data-section={letter}>
								<div className="records-letter">{letter}</div>
								{group.map((operator) => (
									<button
										key={operator.id}
										type="button"
										className="records-row"
										aria-current={operator === shown ? "true" : undefined}
										onClick={() => operator.sets[0] && onSelect(operator.sets[0].group)}
									>
										{hasPortrait(operator.id) ? <img className="records-thumb" src={portraitUrl(operator.id)} alt="" loading="lazy" /> : <span className="records-thumb" />}
										<span style={{ minWidth: 0 }}>
											<span className="records-name">{operator.name}</span>
											<span className="records-meta">
												<span className="records-stars">{stars(operator.rarity)}</span> {operator.profession}
											</span>
										</span>
										<span className="records-meta">{operator.sets.length}</span>
									</button>
								))}
							</div>
						))}
					</Box>
					{/* The A-Z jump stands in for the list's scrollbar, which is hidden beside it. It needs more height than a phone's short list has,
					    so there the search box does its job and the scrollbar stays. */}
					{narrow ? null : <LetterRail list={list} letters={allLetters} available={byLetter} />}
				</Box>
			</Box>
			{shown ? <RecordDetail key={shown.id} operator={shown} onBack={narrow ? back : null} /> : <Box sx={{ flex: 1 }} />}
		</Box>
	);
}

export default memo(RecordsBrowser);
