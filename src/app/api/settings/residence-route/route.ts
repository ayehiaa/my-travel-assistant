import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAuthUser } from '@/lib/auth'
import { isMember } from '@/lib/access'
import { createAdminClient } from '@/lib/supabase/admin'
import { ROUTE_MIGRATION_WARNING } from '@/lib/residenceRoute'

const BodySchema = z.object({ years: z.union([z.literal(3), z.literal(5)]) })

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isMember(user.access)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose 3 or 5 years' }, { status: 400 })

  const supabase = createAdminClient()
  const { error } = await supabase
    .from('user_roles')
    .update({ residence_route_years: parsed.data.years })
    .eq('user_id', user.id)

  if (error) {
    const missingColumn = /residence_route_years/.test(error.message)
    return NextResponse.json(
      { error: missingColumn ? ROUTE_MIGRATION_WARNING : 'Failed to save' },
      { status: 500 },
    )
  }
  return NextResponse.json({ ok: true, years: parsed.data.years })
}
