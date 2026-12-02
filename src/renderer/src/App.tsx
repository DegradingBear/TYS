import { LessonPage } from './lesson/LessonPage'
import { SAMPLE_LESSON_MARKDOWN, SAMPLE_LESSON_TITLE } from './lesson/sampleLesson'

function App(): React.JSX.Element {
  return <LessonPage title={SAMPLE_LESSON_TITLE} markdown={SAMPLE_LESSON_MARKDOWN} />
}

export default App
