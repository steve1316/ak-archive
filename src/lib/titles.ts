/**
 * Tab titles for the character pages. The kit adds the site name after them, so these build only the page's own part.
 */

import type { Operator } from "../types/operator.js";

/**
 * An operator's tab title, with their rarity and class so same-name forms such as the three Amiyas read apart.
 *
 * @param operator The operator.
 * @returns The title, such as `Amiya (5* Guard)`.
 */
export function operatorTitle(operator: Pick<Operator, "name" | "rarity" | "profession">): string {
	return `${operator.name} (${operator.rarity}* ${operator.profession})`;
}

/**
 * An enemy's tab title, with its level.
 *
 * @param name The name of the variant on screen.
 * @param level The enemy's level, such as `Elite`.
 * @returns The title, such as `Introspection (Elite)`.
 */
export function enemyTitle(name: string, level: string): string {
	return `${name} (${level})`;
}
