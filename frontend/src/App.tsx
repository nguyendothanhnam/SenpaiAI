import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { lazy, Suspense } from 'react'
import { useAuth } from './services/auth'
import { AiPolicyNotice } from './components/AiPlansPanel'
import Layout from './components/Layout'
import Placement from './pages/Placement'
import PlacementGate from './components/placement/PlacementGate'
import Login from './pages/Login'
import Chat from './pages/Chat'
import Grammar from './pages/Grammar'
import Library from './pages/Library'
import Profile from './pages/Profile'
import Pets from './pages/Pets'
import Today from './pages/Today'
import MistakeNotebook from './pages/MistakeNotebook'
import LoadingSpinner from './components/LoadingSpinner'
import SessionNotice from './components/SessionNotice'
import GameHub from './pages/GameHub'
import MinigameRoom from './pages/MinigameRoom'
const MiniGame = lazy(() => import('./pages/MiniGame'))
const PetShop = lazy(() => import('./pages/PetShop'))
const AdminEntry = lazy(() => import('./features/adminAi/AdminEntry'))
import Quiz from './pages/Quiz.jsx'
import Kanji from './pages/Kanji.jsx'
import QuizManual from './pages/QuizManual.jsx'
import QuizUpload from './pages/QuizUpload.jsx'
import QuizPlay from './pages/QuizPlay.jsx'
import Flashcard from './pages/Flashcard.jsx'
import FlashcardManual from './pages/FlashcardManual.jsx'
import FlashcardPlay from './pages/FlashcardPlay.jsx'
import FlashcardPage from './features/flashcards/Flashcards'
import Analytics from './pages/Analytics.jsx'
import Settings from './pages/Settings'
import AiPlan from './pages/AiPlan'
import { RenewalNotice } from './features/payments/Membership'
const PublicPolicies = lazy(() => import('./features/payments/SalesInfo').then(module => ({default:module.PublicPolicies})))
const PaymentPage = lazy(() => import('./features/payments/PaymentPage'))
import GrammarPractice from './pages/GrammarPractice'
import GrammarLessons from './pages/GrammarLessons'
import ThemeShop from './pages/ThemeShop'
import DailyChallenge from './pages/DailyChallenge'
import ListeningLessons from './pages/ListeningLessons'
import ListeningPlayer from './pages/ListeningPlayer'
import InternshipRoleplay from './pages/InternshipRoleplay'
import KanjiLookupScope from './components/kanji/KanjiLookupScope'

function App() {
  const { user, isLoading } = useAuth()
  const { pathname, hash } = useLocation()

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <Suspense fallback={<LoadingSpinner size="lg" />}>
      <AdminEntry />
    </Suspense>
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    )
  }

  if (!user && /^\/payments\/(terms|refund|privacy|support)\/?$/.test(pathname)) {
    return <Suspense fallback={<LoadingSpinner/>}><PublicPolicies/></Suspense>
  }

  if (!user) {
    // Keep only the opaque reference across login. Discard all gateway query parameters.
    if (/^\/payments\/result\/[a-f0-9]{32}$/.test(pathname)) {
      sessionStorage.setItem('senpai-return-to', pathname)
    }
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  return (
    <><SessionNotice /><AiPolicyNotice key={user.id} userId={user.id} /><PlacementGate><Layout><KanjiLookupScope>
      <RenewalNotice uid={user.id} />
      <Routes>
        <Route path="/placement" element={<Placement />} />
        <Route path="/" element={<Navigate to="/today" replace />} />
        <Route path="/today" element={<Today />} />
        <Route path="/mistakes" element={<MistakeNotebook />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/chat/:conversationId" element={<Chat />} />
        <Route path="/grammar" element={<Grammar />} />
        <Route path="/grammar/practice" element={<GrammarPractice />} />
        <Route path="/grammar/lessons" element={<GrammarLessons />} />
        <Route path="/grammar/lessons/:lessonId" element={<GrammarLessons />} />
        <Route path="/library" element={<Library />} />
        <Route path="/games" element={<GameHub />} />
        <Route path="/games/rooms" element={<MinigameRoom />} />
        <Route path="/games/kanji" element={<Navigate to="/kanji?mode=study" replace />} />
        <Route path="/games/:gameId" element={<Suspense fallback={<LoadingSpinner />}><MiniGame /></Suspense>} />
        <Route path="/quiz" element={<Quiz />} />
        <Route path="/quiz/manual" element={<QuizManual />} />
        <Route path="/quiz/upload" element={<QuizUpload />} />
        <Route path="/quiz/play" element={<QuizPlay />} />
        <Route path="/flashcard" element={<Flashcard />} />
        <Route path="/flashcard/manual" element={<FlashcardManual />} />
        <Route path="/flashcard/play" element={<FlashcardPlay />} />
        <Route path="/flashcard/learn" element={<FlashcardPage view="learn" />} />
        <Route path="/flashcard/test" element={<FlashcardPage view="test" />} />
        <Route path="/flashcard/stats" element={<FlashcardPage view="stats" />} />
        <Route path="/flashcard/:deckId" element={<FlashcardPage view="detail" />} />
        <Route path="/kanji" element={<Kanji />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/pets" element={<Pets />} />
        <Route path="/pets/shop" element={<Suspense fallback={<LoadingSpinner />}><PetShop /></Suspense>} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/settings" element={hash === '#ai-usage' ? <Navigate replace to="/ai-plan#ai-usage" /> : <Settings />} />
        <Route path="/ai-plan" element={<AiPlan key={user.id} uid={user.id} />} />
        <Route path="/payments/*" element={<Suspense fallback={<LoadingSpinner />}><PaymentPage uid={user.id} /></Suspense>} />
        <Route path="/shop" element={<ThemeShop />} />
        <Route path="/daily" element={<DailyChallenge />} />
        <Route path="/settings/reminders" element={<Settings />} />
        <Route path="/listening" element={<ListeningLessons />} />
        <Route path="/listening/:id" element={<ListeningPlayer />} />
        <Route path="/interview" element={<InternshipRoleplay />} />
        <Route path="/internship" element={<Navigate to="/interview" replace />} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
    </KanjiLookupScope></Layout></PlacementGate></>
  )
}

export default App
