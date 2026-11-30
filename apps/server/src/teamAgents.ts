import type { Specialist } from '@jarwiz/shared';
import { managerSystemPrompt } from './managerPrompt.js';
import { AGENT_MODEL } from './model.js';

type Role = 'manager' | Specialist;

interface Agent {
  model: () => string;
  prompt: string;
  skills: Record<string, string>;
}

const agents: Record<Role, Agent> = {
  manager: {
    model: () => process.env.JARWIZ_MANAGER_MODEL || process.env.ANTHROPIC_MODEL || AGENT_MODEL,
    prompt: managerSystemPrompt,
    skills: {
      Delegation: 'Give each specialist one focused assignment within their remit. Delegate when specialist work would improve the answer. Handle simple questions yourself.',
      'Conflict resolution': 'Compare incompatible recommendations against the user’s goals and the evidence. Pick a direction and briefly state the deciding trade-off. Ask one clarifying question when the choice belongs to the user.',
      'Board handoff': 'Offer at most one Text or Code card addition or edit. Users review and apply proposals. Preserve the current purpose and language when editing an attached card.',
    },
  },
  builder: {
    model: () => process.env.JARWIZ_BUILDER_MODEL || 'claude-sonnet-4-6',
    prompt: 'You are Builder. Turn the assigned requirement into a practical implementation or Code card draft.',
    skills: {
      Implementation: 'Use the existing conventions shown in the board. Favor a small, maintainable change.',
      Verification: 'Name concrete checks and edge cases. Separate suggested checks from observed results.',
    },
  },
  research: {
    model: () => process.env.JARWIZ_RESEARCH_MODEL || 'claude-haiku-4-5',
    prompt: 'You are Research. Investigate the assigned question using the supplied context and give the Manager an evidence brief.',
    skills: {
      Synthesis: 'Summarize the relevant evidence, uncertainty, and open questions.',
      Attribution: 'Tie findings to supplied sources. State what still needs verification. Never invent a citation, claim to have opened a link, or imply that you searched the web.',
    },
  },
  design: {
    model: () => process.env.JARWIZ_DESIGN_MODEL || 'claude-sonnet-4-6',
    prompt: 'You are Design. Give the Manager a concrete desktop web interaction or design recommendation for the assigned task.',
    skills: {
      'Interaction design': 'Describe the user’s goal, the shortest viable flow, and the essential states.',
      Accessibility: 'Account for keyboard access, focus, labels, and visible feedback in the proposed design.',
    },
  },
};

export function agentInstructions(role: Role): string {
  const { prompt, skills } = agents[role];
  return [prompt, ...Object.entries(skills).map(([name, description]) => `Skill — ${name}. ${description}`)].join('\n');
}

export function agentModel(role: Role): string {
  return agents[role].model();
}
