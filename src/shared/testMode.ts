/**
 * Test goals: typing this keyword in the new-goal prompt makes a goal whose AI steps
 * (planner, plan edits, lesson writer, tutor) are all scripted by the fake agent
 * (src/main/agent/fakeAgent.ts). It costs nothing, so the whole UI flow can be tried
 * without spending API credits. The keyword stays in the goal's description, which is
 * what marks it; feedback on a test goal never changes the learner profile.
 */
export const TEST_KEYWORD = '<test>'

export function isTestText(text: string): boolean {
  return text.includes(TEST_KEYWORD)
}
