import { Box, Typography } from "@mui/material";
import type { SxProps, Theme } from "@mui/material";

/** The placeholder's stand-in icon, such as an operator's class icon or an enemy's icon, greyed so it reads as absent rather than as content. */
const PLACEHOLDER_ICON_SX: SxProps<Theme> = { width: 70, display: "block", mx: "auto", mb: 1.125, opacity: 0.45, filter: "grayscale(1)" };

/** Props for StagePlaceholder. */
interface StagePlaceholderProps {
	/** The image that stands in for the animation, such as an operator's class icon or an enemy's icon, or null for none. */
	iconUrl: string | null;
	/** Why no animation is playing. */
	message: string;
}

/**
 * What the stage shows when no animation plays: a greyed stand-in image and the reason.
 *
 * @param props Component props.
 * @returns The placeholder.
 */
export default function StagePlaceholder({ iconUrl, message }: StagePlaceholderProps) {
	return (
		<Box sx={{ textAlign: "center", px: 2 }}>
			{iconUrl ? <Box component="img" src={iconUrl} alt="" sx={PLACEHOLDER_ICON_SX} /> : null}
			<Typography variant="body2" color="text.secondary">
				{message}
			</Typography>
		</Box>
	);
}
