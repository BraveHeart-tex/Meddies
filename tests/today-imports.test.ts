import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import ts from 'typescript'
import { test } from 'vitest'

/**
 * Today's first load carries only the code Today renders (#648): Medications screens stay in
 * their own route chunks, and the dose forms with their form libraries load after Today settles
 * (#660). Walks static value imports, so `import type` and type-only specifiers do not count;
 * dynamic `import()` is not followed.
 */
const config = ts.parseJsonConfigFileContent(
  ts.readConfigFile('tsconfig.json', ts.sys.readFile).config,
  ts.sys,
  process.cwd(),
)

function valueImports(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const specifiers: string[] = []
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause
      if (clause?.isTypeOnly) continue
      const named = clause?.namedBindings
      const onlyTypes =
        clause &&
        !clause.name &&
        named &&
        ts.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((element) => element.isTypeOnly)
      if (!onlyTypes) specifiers.push((statement.moduleSpecifier as ts.StringLiteral).text)
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      !statement.isTypeOnly
    ) {
      specifiers.push((statement.moduleSpecifier as ts.StringLiteral).text)
    }
  }
  return specifiers
}

/** The project files and the external package specifiers `entry` reaches. */
function reachableFrom(entry: string) {
  const seen = new Set<string>()
  const packages = new Set<string>()
  const pending = [resolve(entry)]
  while (pending.length > 0) {
    const file = pending.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const specifier of valueImports(file)) {
      const resolved = ts.resolveModuleName(specifier, file, config.options, ts.sys).resolvedModule
      if (!resolved || resolved.isExternalLibraryImport) {
        if (!specifier.startsWith('.')) packages.add(specifier)
        continue
      }
      if (resolved.extension === ts.Extension.Dts) continue
      pending.push(resolve(resolved.resolvedFileName))
    }
  }
  return { files: new Set([...seen].map((file) => relative(process.cwd(), file))), packages }
}

test("Today's page reaches no Medication detail, schedule setup or schedule resume code", () => {
  const reachable = reachableFrom('src/app/page.tsx').files
  // Guards the walk itself: Today's dose list must be found.
  assert.ok(reachable.has('src/features/schedules/today-schedule.tsx'))
  for (const screen of [
    'src/features/schedules/medication-detail.tsx',
    'src/features/schedules/schedule-setup-form.tsx',
    'src/features/schedules/schedule-resume-screen.tsx',
  ])
    assert.ok(!reachable.has(screen), `Today's page imports ${screen}`)
})

// Regression: a static import of a dose form, or of a helper module that imports zod, pulls the
// form libraries back into Today's first load.
test("Today's page reaches no react-hook-form or zod until a dose drawer's form loads", () => {
  const { files, packages } = reachableFrom('src/app/page.tsx')
  // Guards the walk itself: Today's dose rows and their package imports must be found.
  assert.ok(files.has('src/features/schedules/dose-actions.tsx'))
  assert.ok(files.has('src/features/unscheduled-doses/unscheduled-dose-row.tsx'))
  assert.ok(packages.has('react'))
  for (const form of [
    'src/features/schedules/taken-form.tsx',
    'src/features/unscheduled-doses/unscheduled-dose-form.tsx',
  ])
    assert.ok(!files.has(form), `Today's page imports ${form}`)
  const formLibraries = [...packages].filter((name) =>
    /^(react-hook-form|zod|@hookform\/)/.test(name),
  )
  assert.deepEqual(formLibraries, [], `Today's page imports ${formLibraries.join(', ')}`)
})
