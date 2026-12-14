import { createRouter, createWebHashHistory } from 'vue-router'
import { useUserStore } from '@/stores/user'

// Lazy import with error fallback — 網路斷線時不會白屏
function lazyLoad(loader: () => Promise<any>) {
    return () => loader().catch(() => {
        return import('../views/LoginView.vue')
    })
}

const router = createRouter({
    history: createWebHashHistory(
        import.meta.env.BASE_URL),
    routes: [{
            path: '/',
            redirect: '/login'
        },
        {
            path: '/login',
            name: 'login',
            component: () =>
                import ('../views/LoginView.vue'),
            meta: { requiresAuth: false }
        },
        {
            path: '/admin',
            component: () =>
                import ('../components/layout/MainLayout.vue'),
            redirect: '/admin/dashboard',
            meta: { requiresAuth: true },
            children: [
                // ===== 第一層：主要功能 =====
                {
                    path: 'dashboard',
                    name: 'Dashboard',
                    component: lazyLoad(() => import('../views/Dashboard/Overview.vue'))
                },
                {
                    path: 'events',
                    name: 'Events',
                    component: lazyLoad(() => import('../views/Events/List.vue'))
                },
                {
                    path: 'account',
                    name: 'Account',
                    component: lazyLoad(() => import('../views/Account/Permissions.vue'))
                },
                {
                    path: 'merchant-invites',
                    name: 'MerchantInvites',
                    component: lazyLoad(() => import('../views/Invites/MerchantInvite.vue'))
                },
                {
                    path: 'all-participants',
                    name: 'AllParticipants',
                    component: lazyLoad(() => import('../views/AllParticipants/List.vue'))
                },
                // ===== 第二層：活動管理功能 =====
                {
                    path: 'registration-setting',
                    name: 'RegistrationSetting',
                    component: lazyLoad(() => import('../views/Registration/Setting.vue'))
                },
                {
                    path: 'guests',
                    name: 'Guests',
                    component: lazyLoad(() => import('../views/Guests/List.vue'))
                },
                {
                    path: 'seating-plan',
                    name: 'SeatingPlan',
                    component: lazyLoad(() => import('../views/Guests/SeatManager.vue'))
                },
                {
                    path: 'venue-map',
                    name: 'VenueMap',
                    component: lazyLoad(() => import('../views/Guests/VenueMap.vue'))
                },
                {
                    path: 'form-fields',
                    name: 'FormFields',
                    component: lazyLoad(() => import('../views/Fields/Config.vue'))
                },
                {
                    path: 'notifications',
                    name: 'Notifications',
                    component: lazyLoad(() => import('../views/Notifications/EmailEditor.vue'))
                },
                {
                    path: 'participants',
                    name: 'Participants',
                    component: lazyLoad(() => import('../views/Participants/List.vue'))
                },
                {
                    path: 'checkin-history',
                    name: 'CheckInHistory',
                    component: lazyLoad(() => import('../views/CheckIn/History.vue'))
                },
                {
                    path: 'badge-printing',
                    name: 'BadgePrinting',
                    component: lazyLoad(() => import('../views/Badges/Printer.vue'))
                },
                {
                    path: 'lottery-winners',
                    name: 'LotteryWinners',
                    component: lazyLoad(() => import('../views/Lottery/Winners.vue'))
                },
                {
                    path: 'organizer-info',
                    name: 'OrganizerInfo',
                    component: lazyLoad(() => import('../views/Organizer/CompanyInfo.vue'))
                },
                {
                    path: 'ai-service',
                    name: 'AIService',
                    component: lazyLoad(() => import('../views/AI-Service/BotSetting.vue'))
                }
            ]
        },
        // ===== 手機端：報到掃描器（無需登入，用 check-in token 驗證）=====
        {
            path: '/mobile/checkin',
            name: 'MobileScanner',
            component: () =>
                import ('../views/CheckIn/MobileScanner.vue'),
            meta: { requiresAuth: false }
        },
        // ===== 手機端：掃描後選擇列印站（無需登入）=====
        {
            path: '/mobile/print-dispatch',
            name: 'MobilePrintDispatch',
            component: () =>
                import ('../views/CheckIn/MobilePrintDispatch.vue'),
            meta: { requiresAuth: false }
        },
        // ===== 獨立列印站台（電腦專用視窗，站台 1/2/3）=====
        {
            path: '/print/station/:slot',
            name: 'PrintStation',
            component: () =>
                import ('../views/Badges/PrintStation.vue'),
            meta: { requiresAuth: false }
        },
        // ===== 即時座位監控（獨立全螢幕頁面，可新分頁開啟）=====
        {
            path: '/seat-monitor',
            name: 'SeatMonitor',
            component: () =>
                import ('../views/Guests/SeatMonitorPage.vue'),
            meta: { requiresAuth: false }
        },
        // ===== 公開報名頁面（不需登入）=====
        {
            path: '/r/:shortLink',
            name: 'PublicRegister',
            component: () =>
                import ('../views/Registration/PublicPage.vue'),
            meta: { requiresAuth: false }
        },
        // ===== 404 — 未匹配路由導回登入頁 =====
        {
            path: '/:pathMatch(.*)*',
            redirect: '/login'
        }
    ]
})

// 路由守衛
router.beforeEach((to, _from, next) => {
    const userStore = useUserStore()
    const isAuth = userStore.checkAuth()

    // 檢查是否需要身份驗證
    if (to.meta.requiresAuth) {
        if (!isAuth) {
            next({ path: '/login', query: { redirect: to.fullPath } })
        } else {
            next()
        }
    } else {
        if (to.path === '/login' && isAuth) {
            next('/admin/dashboard')
        } else {
            next()
        }
    }
})

export default router
