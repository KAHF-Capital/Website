import Head from 'next/head'
import Signup from '../src/pages/Signup'

export default function SignupPage() {
  return (
    <>
      <Head>
        <title>Create your account — KAHF Capital</title>
        <meta name="description" content="Create a KAHF Capital account to get Kaia's texts when a tradeable dark pool read clears." />
      </Head>
      <Signup />
    </>
  )
}
