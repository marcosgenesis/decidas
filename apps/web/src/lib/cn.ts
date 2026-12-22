import { extendTailwindMerge } from "tailwind-merge";
import { createTV } from "tailwind-variants/config";

/*
 * O tailwind-merge não conhece a escala tipográfica do AlignUI e trata
 * `text-label-sm` como cor, descartando-o ao lado de `text-static-white`.
 */
const TEXTOS = [
	"title-h5",
	"label-md",
	"label-sm",
	"label-xs",
	"paragraph-sm",
	"paragraph-xs",
	"subheading-xs",
	"subheading-2xs",
];
const config = {
	extend: {
		classGroups: {
			"font-size": [{ text: TEXTOS }],
			shadow: [
				{
					shadow: [
						"regular-xs",
						"regular-sm",
						"regular-md",
						"button-primary-focus",
						"button-important-focus",
						"fancy-buttons-primary",
					],
				},
			],
			rounded: [{ rounded: ["10", "20"] }],
		},
	},
};

const twMerge = extendTailwindMerge(config);

export const cn = (...classes: Array<string | false | null | undefined>) =>
	twMerge(classes.filter(Boolean).join(" "));

export const tv = createTV({ twMergeConfig: config });
