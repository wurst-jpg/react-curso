import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import ChallengePage from '../../src/pages/ChallengePage.jsx'
import { ProgressProvider } from '../../src/progress/ProgressContext.jsx'

const runMock = vi.fn()
let previewReady = true

vi.mock('../../src/sandbox/useCheckRunner.js', () => ({
  useCheckRunner: () => ({ run: runMock, ready: previewReady }),
}))

// Sandpack falso: guarda los archivos en estado y ofrece la misma API que usa la página.
vi.mock('@codesandbox/sandpack-react', async () => {
  const React = await import('react')
  const Ctx = React.createContext(null)
  const toEntry = (v) => (typeof v === 'string' ? { code: v } : v)
  function SandpackProvider({ files, options = {}, children }) {
    const [state, setState] = React.useState(() => ({
      files: {
        '/App.js': { code: 'plantilla' },
        '/package.json': { code: '{}' },
        ...Object.fromEntries(Object.entries(files).map(([p, v]) => [p, toEntry(v)])),
      },
      activeFile: options.activeFile ?? Object.keys(files)[0],
    }))
    const sandpack = {
      ...state,
      updateFile: (path, code) =>
        setState((s) => ({ ...s, files: { ...s.files, [path]: { code } } })),
      addFile: (path, code = '') =>
        setState((s) => ({ ...s, files: { ...s.files, [path]: { code } }, activeFile: path })),
      deleteFile: (path) =>
        setState((s) => {
          const next = { ...s.files }
          delete next[path]
          return { ...s, files: next }
        }),
      setActiveFile: (path) => setState((s) => ({ ...s, activeFile: path })),
      openFile: (path) => setState((s) => ({ ...s, activeFile: path })),
    }
    return <Ctx.Provider value={{ sandpack, listen: () => () => {} }}>{children}</Ctx.Provider>
  }
  const useSandpack = () => React.useContext(Ctx)
  function SandpackCodeEditor() {
    const { sandpack } = useSandpack()
    return (
      <textarea
        aria-label="Editor de código"
        value={sandpack.files[sandpack.activeFile]?.code ?? ''}
        onChange={(e) => sandpack.updateFile(sandpack.activeFile, e.target.value)}
      />
    )
  }
  const SandpackPreview = React.forwardRef(function SandpackPreview(_props, ref) {
    React.useImperativeHandle(ref, () => ({ getClient: () => null, clientId: 'x' }))
    return <div data-testid="preview" />
  })
  return { SandpackProvider, useSandpack, SandpackCodeEditor, SandpackPreview }
})

function renderAt(path) {
  return render(
    <ProgressProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/reto/:challengeId"
            element={
              <>
                <Link to="/reto/m00-l2-c1">Ir al otro reto</Link>
                <ChallengePage />
              </>
            }
          />
                  </Routes>
      </MemoryRouter>
    </ProgressProvider>,
  )
}

let copied
beforeEach(() => {
  localStorage.clear()
  runMock.mockReset()
  previewReady = true
})

// userEvent.setup() instala su propio portapapeles: el falso se pone después.
function mockClipboard() {
  copied = null
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(async (t) => void (copied = t)) },
    configurable: true,
  })
}

async function ask(user, doubt) {
  await user.click(screen.getByRole('button', { name: 'Pregúntale a Claude' }))
  if (doubt) await user.type(screen.getByLabelText('¿Qué no entiendes? (opcional)'), doubt)
  await user.click(screen.getByRole('button', { name: 'Copiar pregunta' }))
  await screen.findByText(/¡Copiado!/)
}

test('copia el reto con el código en vivo y sin resultados si no se comprobó', async () => {
  const user = userEvent.setup()
  mockClipboard()
  renderAt('/reto/m00-l1-c1')
  await user.type(screen.getByLabelText('Editor de código'), '{{/* mi cambio */}')
  await ask(user, 'no entiendo el h1')
  expect(copied).toContain('Estoy haciendo el Curso de React, un curso interactivo.')
  expect(copied).not.toContain('no se ejecuta')
  expect(copied).toContain('no entiendo el h1')
  expect(copied).toContain('Instrucciones del reto:')
  expect(copied).toContain('cambia el texto del título')
  expect(copied).toContain('{/* mi cambio */}')
  expect(copied).toContain('### /src/main.jsx')
  expect(copied).not.toContain('### /App.js')
  expect(copied).not.toContain('__harness__')
  expect(copied).not.toContain('__runner__')
  expect(copied).not.toContain('__entry__')
  expect(copied).not.toContain('package.json')
  expect(copied).toContain('Todavía no he pulsado Comprobar.')
  expect(copied).toContain('Pistas que ya abrí: 0 de')
})

test('incluye el resultado de Comprobar y solo las pistas abiertas, nunca la solución', async () => {
  const user = userEvent.setup()
  mockClipboard()
  runMock.mockResolvedValue([
    { index: 0, label: 'La página dice "¡Hola, React!"', status: 'fail', message: 'No encontré ese texto.' },
  ])
  renderAt('/reto/m00-l1-c1')
  await user.click(screen.getByRole('button', { name: /^pista$/i }))
  await user.click(screen.getByRole('button', { name: 'Comprobar' }))
  await screen.findByText('No encontré ese texto.')
  await ask(user)
  expect(copied).toContain('❌ La página dice "¡Hola, React!"')
  expect(copied).toContain('No encontré ese texto.')
  expect(copied).toContain('El texto está entre las etiquetas <h1> y </h1>.')
  expect(copied).not.toContain('Borra "Texto por cambiar"')
  expect(copied).not.toContain('<h1>¡Hola, React!</h1>')
  expect(copied).toContain('No escribí una duda concreta')
})

test('si ya vio la solución, lo dice (y el código de la solución no se copia)', async () => {
  const user = userEvent.setup()
  mockClipboard()
  renderAt('/reto/m00-l1-c1')
  await user.click(screen.getByRole('button', { name: 'Ver solución' }))
  await user.click(screen.getByRole('button', { name: 'Sí, ver la solución' }))
  await ask(user)
  expect(copied).toContain('Ya vi la solución de este reto.')
})

test('al cambiar de reto el panel se cierra y la duda se borra', async () => {
  const user = userEvent.setup()
  mockClipboard()
  renderAt('/reto/m00-l1-c1')
  await user.click(screen.getByRole('button', { name: 'Pregúntale a Claude' }))
  await user.type(screen.getByLabelText('¿Qué no entiendes? (opcional)'), 'duda vieja')
  await user.click(screen.getByRole('link', { name: 'Ir al otro reto' }))
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Di hola' })).toBeNull())
  expect(screen.queryByLabelText('¿Qué no entiendes? (opcional)')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Pregúntale a Claude' }))
  expect(screen.getByLabelText('¿Qué no entiendes? (opcional)')).toHaveValue('')
})
