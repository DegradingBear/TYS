import { useRef, useState, type ComponentProps } from 'react'
import type { ExtraProps } from 'react-markdown'
import { codeLanguage } from './highlight'

type CopyState = 'idle' | 'copied' | 'failed'

/** The language of the <code> inside a fenced block, if labelled. */
function languageOf(node: ExtraProps['node']): string | null {
  const code = node?.children.find((c) => c.type === 'element' && c.tagName === 'code')
  return code?.type === 'element' ? codeLanguage(code.properties.className) : null
}

/** A <pre> block with a language label and a copy button above it. */
export function CodeBlock({
  node,
  children,
  ...rest
}: ComponentProps<'pre'> & ExtraProps): React.JSX.Element {
  const preRef = useRef<HTMLPreElement>(null)
  const [copy, setCopy] = useState<CopyState>('idle')
  const language = languageOf(node)

  const onCopy = (): void => {
    const text = preRef.current?.textContent ?? ''
    navigator.clipboard.writeText(text).then(
      () => setCopy('copied'),
      () => setCopy('failed')
    )
    window.setTimeout(() => setCopy('idle'), 1500)
  }

  return (
    <div className="md-code">
      <div className="md-code-bar">
        <span className="md-code-lang">{language ?? ''}</span>
        <button type="button" className="md-code-copy" onClick={onCopy}>
          {copy === 'copied' ? 'Copied' : copy === 'failed' ? 'Copy failed' : 'Copy'}
        </button>
      </div>
      <pre ref={preRef} {...rest}>
        {children}
      </pre>
    </div>
  )
}
