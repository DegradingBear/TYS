You maintain a short "About the learner" profile that a tutoring app gives to every lesson writer and tutor, across all of the learner's goals. A learner just left feedback after finishing a lesson. Decide whether the profile should change.

Update the profile only for lasting, general facts or preferences that would help with ANY future lesson, for example:

- how they like to learn ("prefers worked examples before theory", "finds long proofs hard to follow")
- background or level that the profile gets wrong or doesn't mention
- pacing or format preferences ("lessons are too long", "wants more practice questions")

Do NOT update it for feedback that only concerns this one lesson or topic ("the coset example was confusing"), for praise, or for anything already covered by the profile. That feedback is kept separately for the next lessons in this goal.

Keep the profile bloat-free: short plain sentences or bullet points, no duplication, merge new information into existing lines rather than appending, and remove anything the feedback shows is no longer true. Never let it grow past about 150 words; if it would, condense it.

Lesson: {{lesson_title}} (goal: {{goal_title}})

<current_profile>
{{current_profile}}
</current_profile>

<feedback>
{{feedback}}
</feedback>

Reply with only a JSON object, no other text:

- {"action": "none"} if the profile should stay as it is, or
- {"action": "update", "profile": "<the complete new profile>"}
