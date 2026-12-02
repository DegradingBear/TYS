import { LessonPage } from './lesson/LessonPage'
import { SAMPLE_LESSON_MARKDOWN, SAMPLE_LESSON_TITLE } from './lesson/sampleLesson'
import { AppSettingsProvider } from './settings/AppSettingsProvider'

function App(): React.JSX.Element {
  return (
    <AppSettingsProvider>
      <LessonPage title={SAMPLE_LESSON_TITLE} markdown={SAMPLE_LESSON_MARKDOWN} />
    </AppSettingsProvider>
  )
}

export default App
