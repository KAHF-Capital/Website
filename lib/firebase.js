// Firebase Client Configuration
import { initializeApp, getApps } from 'firebase/app';
import { 
  getAuth, 
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  onAuthStateChanged,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup
} from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

// Firebase configuration - add these to your .env.local file
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
};

// Check if Firebase is configured
const isFirebaseConfigured = firebaseConfig.apiKey && firebaseConfig.projectId;

// Initialize Firebase in the browser only. Next.js evaluates this module
// during server rendering, and the Auth SDK needs browser APIs.
let app = null;
let auth = null;
let db = null;
let googleProvider = null;

const isBrowser = typeof window !== 'undefined';

if (isFirebaseConfigured && isBrowser) {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
  auth = getAuth(app);
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
} else if (isBrowser) {
  console.warn('Firebase is not configured. Please add Firebase credentials to .env.local');
}

function clientReady() {
  return Boolean(isFirebaseConfigured && auth && db);
}

// Shape the security rules accept for a new profile. Billing stays free here.
// The Admin SDK is the only writer that can later set Pro.
function newProfilePayload(firebaseUser, displayName) {
  const email = (firebaseUser.email || '').trim().toLowerCase();
  const rawName = displayName !== undefined && displayName !== null
    ? displayName
    : firebaseUser.displayName;
  const name = String(rawName || '').trim().slice(0, 120);
  const photo = String(firebaseUser.photoURL || '');
  const payload = {
    uid: firebaseUser.uid,
    email,
    displayName: name || null,
    createdAt: serverTimestamp(),
    subscription: {
      status: 'free',
      stripeCustomerId: null,
      stripeSubscriptionId: null
    },
    preferences: {
      minVolumeRatio: 3,
      watchlist: [],
      maxAlertsPerDay: 25
    }
  };
  if (photo.startsWith('https://') && photo.length <= 2000) {
    payload.photoURL = photo;
  }
  return payload;
}

export async function ensureUserProfile(firebaseUser, displayName) {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  if (!firebaseUser || !auth.currentUser || auth.currentUser.uid !== firebaseUser.uid) {
    return { success: false, error: 'You can only read your own profile.' };
  }
  const ref = doc(db, 'users', firebaseUser.uid);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    return { success: true, data: existing.data(), created: false };
  }
  const payload = newProfilePayload(firebaseUser, displayName);
  if (!payload.email) {
    return { success: false, error: 'An email address is required to save your profile.' };
  }
  await setDoc(ref, payload);
  const created = await getDoc(ref);
  return { success: true, data: created.exists() ? created.data() : payload, created: true };
}

// Sign up with email and password
export async function signUp(email, password, displayName) {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;
    
    // Update display name
    if (displayName) {
      await updateProfile(user, { displayName });
    }
    
    // Profile row. subscription must stay the free placeholder; Firestore
    // rules reject any other billing value. The Admin SDK sets Pro after Stripe.
    const profile = await ensureUserProfile(user, displayName);
    if (!profile.success) {
      return { success: false, error: profile.error || 'Could not save your profile.' };
    }
    
    return { success: true, user };
  } catch (error) {
    console.error('Sign up error:', error);
    return { success: false, error: getAuthErrorMessage(error.code) };
  }
}

// Sign in with email and password
export async function signIn(email, password) {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    return { success: true, user: userCredential.user };
  } catch (error) {
    console.error('Sign in error:', error);
    return { success: false, error: getAuthErrorMessage(error.code) };
  }
}

// Sign in with Google
export async function signInWithGoogle() {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;
    
    const profile = await ensureUserProfile(user);
    if (!profile.success) {
      return { success: false, error: profile.error || 'Could not save your profile.' };
    }
    
    return { success: true, user };
  } catch (error) {
    console.error('Google sign in error:', error.code, error.message);
    return { success: false, error: getAuthErrorMessage(error.code, error.message) };
  }
}

// Sign out
export async function logOut() {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  try {
    await signOut(auth);
    return { success: true };
  } catch (error) {
    console.error('Sign out error:', error);
    return { success: false, error: error.message };
  }
}

// Reset password
export async function resetPassword(email) {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  try {
    await sendPasswordResetEmail(auth, email);
    return { success: true };
  } catch (error) {
    console.error('Password reset error:', error);
    return { success: false, error: getAuthErrorMessage(error.code) };
  }
}

// Get user data from Firestore
export async function getUserData(uid) {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return { success: false, error: 'You can only read your own profile.' };
  }
  try {
    const userDoc = await getDoc(doc(db, 'users', uid));
    if (userDoc.exists()) {
      return { success: true, data: userDoc.data() };
    }
    return { success: false, error: 'User not found' };
  } catch (error) {
    console.error('Get user data error:', error);
    return { success: false, error: error.message };
  }
}

// Subscription status is written only by the Admin SDK (Stripe webhook,
// claim, and grant-pro). The browser must not be able to grant Pro.

// Update user preferences
export async function updateUserPreferences(uid, preferences) {
  if (!clientReady()) {
    return { success: false, error: 'Firebase is not configured' };
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return { success: false, error: 'You can only update your own profile.' };
  }
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferences: preferences,
      updatedAt: serverTimestamp()
    });
    return { success: true };
  } catch (error) {
    console.error('Update preferences error:', error);
    return { success: false, error: error.message };
  }
}

// Get friendly error messages
function getAuthErrorMessage(errorCode, rawMessage) {
  switch (errorCode) {
    case 'auth/email-already-in-use':
      return 'This email is already registered. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled. Enable it in Firebase Console → Authentication → Sign-in method.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please try again.';
    case 'auth/wrong-password':
      return 'Incorrect password. Please try again.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please try again later.';
    case 'auth/popup-closed-by-user':
      return 'Sign in was cancelled.';
    case 'auth/popup-blocked':
      return 'Pop-up was blocked by your browser. Please allow pop-ups for this site.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized. Add it in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/configuration-not-found':
      return 'Firebase Authentication is not enabled. Go to Firebase Console → Authentication → Get started, then enable Google sign-in.';
    case 'auth/cancelled-popup-request':
      return 'Sign in was cancelled.';
    case 'permission-denied':
    case 'firestore/permission-denied':
      return 'Could not save your profile. Please try again, or contact support if this continues.';
    default:
      console.error(`Unhandled auth error: ${errorCode}`, rawMessage);
      return rawMessage || `Authentication error (${errorCode || 'unknown'}). Please try again.`;
  }
}

export { auth, db, onAuthStateChanged };

