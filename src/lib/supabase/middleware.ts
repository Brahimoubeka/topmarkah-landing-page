import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isOrdersOnlyEmail } from '@/lib/admin-auth'

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const isAdminRoute = pathname.startsWith('/admin')

  // Fast-path for public visitors: do not execute remote auth roundtrip on landing page
  if (!isAdminRoute) {
    return NextResponse.next({
      request,
    })
  }

  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // IMPORTANT: Avoid writing any logic between createServerClient and
  // supabase.auth.getUser(). A simple mistake could make it very hard to debug
  // issues with users being randomly logged out.

  let user = null
  try {
    const { data, error } = await supabase.auth.getUser()
    if (!error && data?.user) {
      user = data.user
    }
  } catch {
    user = null
  }

  const isLoginRoute = pathname === '/admin/login'
  const isResetPasswordRoute = pathname === '/admin/reset-password'
  const isOrdersRoute = pathname === '/admin/orders' || pathname.startsWith('/admin/orders/')
  const userIsOrdersOnly = isOrdersOnlyEmail(user?.email)

  if (isAdminRoute && !isLoginRoute && !isResetPasswordRoute && !user) {
    const url = request.nextUrl.clone()
    url.pathname = '/admin/login'
    return NextResponse.redirect(url)
  }

  if (isLoginRoute && user) {
    const url = request.nextUrl.clone()
    url.pathname = userIsOrdersOnly ? '/admin/orders' : '/admin'
    return NextResponse.redirect(url)
  }

  // If a user is logged in, verify they are actually an admin
  // and enforce orders-only route access when applicable.
  if (isAdminRoute && !isLoginRoute && !isResetPasswordRoute && user) {
    const { data: adminData } = await supabase
      .from('admins')
      .select('id')
      .eq('id', user.id)
      .single()

    if (!adminData) {
      // Not an admin, redirect them away (or logout)
      await supabase.auth.signOut()
      const url = request.nextUrl.clone()
      url.pathname = '/admin/login'
      return NextResponse.redirect(url)
    }

    // Restrict orders-only admin accounts strictly to /admin/orders
    if (userIsOrdersOnly && !isOrdersRoute) {
      const url = request.nextUrl.clone()
      url.pathname = '/admin/orders'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}
