export declare namespace Question {
	export type Option = {
		id: string;
		label: string;
		description: string;
		/**
		 * The option's own visual, as Markdown: an image of this document's own (`![alt](/images/…)`),
		 * a Mermaid fence, a table or a code sketch. Shown framed under the option on every card
		 * surface. Absent when the option has none.
		 */
		preview?: string;
	};

	export type Criterion = {
		id: string;
		label: string;
	};

	export type Mark = "yes" | "partly" | "no";

	export type Marks = { [cell: string]: Mark };

	export type Item = {
		id: string;
		header: string;
		question: string;
		/** Supporting context, shown only in the full decision card. */
		description?: string;
		/** Written response; options must be empty. */
		response?: "text";
		options: Option[];
		/**
		 * What each option is judged against, as columns beside the options. Choice questions
		 * only, at most 5, labels at most 40 characters. Members may append more while open.
		 */
		criteria?: Criterion[];
		multiple: boolean;
		/** Host dialogs preserve raw text, including an explicitly submitted empty answer. */
		verbatim?: true;
	};

	export type Definition = {
		questions: Item[];
	};

	export type DecisionDefinition = {
		questions: [Item];
	};

	export type DraftAnswer = {
		mode: "choices" | "custom";
		choice: string | null;
		options: Record<string, boolean>;
		custom: string;
		/**
		 * Present only when the question has criteria. Cells are `Mark`s, or `null` once a
		 * mark was cleared (the CRDT keeps the register); absent cells are unmarked.
		 */
		marks?: { [cell: string]: Mark | null };
	};

	export type Answer = {
		question: string;
		choices?: string[];
		/** Ids of the chosen options, alongside their labels. */
		optionIds?: string[];
		custom?: string;
		/** Every marked cell at the moment of saving, when the question has criteria. */
		marks?: Marks;
	};
}
