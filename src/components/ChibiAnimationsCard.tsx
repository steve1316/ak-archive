import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import { AnimationsCard } from "archive-kit";
import type { AnimationsCardRow } from "archive-kit";

/** Which of an operator's two chibi rigs is on the stage. Named after upstream's own split: `build_<id>` is battle, `<id>/Back` is dorm. */
export type RigKind = "battle" | "dorm";

/** Which way the battle chibi faces: `front` plays the index's `battle` rig, `back` its `back` rig. */
export type RigFacing = "front" | "back";

/** What the card asks its stage to draw. */
export interface StageRequest {
	/** The selected rig kind. */
	kind: RigKind;
	/** The reader's chosen facing. The stage falls back to the battle rig itself when the current form has no back rig. */
	facing: RigFacing;
	/** Stable callback the stage calls with whether the selected form has a back-facing battle rig, which enables the Back toggle. */
	onHasBack: (hasBack: boolean) => void;
}

/** Props for ChibiAnimationsCard. */
interface ChibiAnimationsCardProps {
	/** Draws the stage for the selected rig kind and facing, or returns null before the subject loads. */
	renderStage: (request: StageRequest) => ReactNode;
	/** Hides the Battle/Dorm and Front/Back rows, for a subject with a single battle rig such as an enemy. */
	battleOnly?: boolean;
}

/**
 * archive-kit's Animations card with AK's rows: Battle and Dorm, then Front and Back under Battle. Back is greyed out while the current form has
 * no back rig. With `battleOnly` the card is just the stage and its caption.
 *
 * @param props Component props.
 * @returns The card.
 */
export default function ChibiAnimationsCard({ renderStage, battleOnly = false }: ChibiAnimationsCardProps) {
	const [kind, setKind] = useState<RigKind>("battle");
	const [chosenFacing, setChosenFacing] = useState<RigFacing>("front");
	const [hasBack, setHasBack] = useState(false);
	// The row shows Front whenever the current form has no back rig, without forgetting the reader's choice for forms that do. The stage
	// itself gets the raw choice below, so a form switch never loads the front rig first only to abort it for the back rig a moment later.
	const displayFacing: RigFacing = hasBack ? chosenFacing : "front";

	const rows = useMemo(() => {
		if (battleOnly) {
			return [];
		}
		const kindRow: AnimationsCardRow<RigKind> = {
			ariaLabel: "Animation set",
			value: kind,
			options: [
				{ value: "battle", label: "Battle" },
				{ value: "dorm", label: "Dorm" }
			],
			onChange: setKind
		};
		if (kind !== "battle") {
			return [kindRow];
		}
		const facingRow: AnimationsCardRow<RigFacing> = {
			ariaLabel: "Battle chibi facing",
			value: displayFacing,
			options: [
				{ value: "front", label: "Front" },
				{ value: "back", label: "Back", disabled: !hasBack }
			],
			onChange: setChosenFacing
		};
		return [kindRow, facingRow];
	}, [battleOnly, kind, displayFacing, hasBack]);

	return <AnimationsCard rows={rows} stage={renderStage({ kind, facing: chosenFacing, onHasBack: setHasBack })} />;
}
