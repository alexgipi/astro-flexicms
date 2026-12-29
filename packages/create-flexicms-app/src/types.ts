import type arg from 'arg'

export interface Args extends arg.Spec {
  '--branch': StringConstructor
  '--db': StringConstructor
  '--db-accept-recommended': BooleanConstructor
  '--db-connection-string': StringConstructor
  '--debug': BooleanConstructor
  '--help': BooleanConstructor
  '--name': StringConstructor
  '--no-deps': BooleanConstructor
  '--no-git': BooleanConstructor
  '--flexicms-version': StringConstructor
  '--template': StringConstructor
  '--use-bun': BooleanConstructor
  '--use-npm': BooleanConstructor
  '--use-pnpm': BooleanConstructor
  '--use-yarn': BooleanConstructor

  '-d': string
  '-h': string
  '-n': string
  '-t': string
}

export type CliArgs = arg.Result<Args>

export interface ProjectTemplate {
  dbType?: DbType
  description?: string
  name: string
  type: 'starter'
  url: string
}

export type PackageManager = 'bun' | 'npm' | 'pnpm' | 'yarn'
export type DbType = 'mongodb' | 'postgres'

export type DbDetails = {
  dbUri?: string
  type: DbType
}
