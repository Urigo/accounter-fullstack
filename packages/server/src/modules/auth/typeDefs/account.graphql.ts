import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The account of whoever is signed in: who they are, how they sign in, where they are signed in, and which programs can act for them "
    myAccount: MyAccount! @requiresSignIn
  }

  extend type Mutation {
    " Remove a way to sign in to the caller's account, and sign them out everywhere else. The last one that works stays, and so does the last second step where signing in takes two (LAST_SECOND_STEP). Fails with REAUTH_REQUIRED when the caller did not sign in just now "
    removeSignInMethod(id: ID!): MyAccount! @requiresSignIn
    " Rename one of the caller's passkeys "
    renamePasskey(id: ID!, name: String!): MyAccount! @requiresSignIn
    " Remove the caller's authenticator app, and the recovery codes unless they still stand in for a passkey. Fails with LAST_SECOND_STEP when signing in takes two steps and no passkey is left, and with REAUTH_REQUIRED when the caller did not sign in just now "
    removeAuthenticatorApp: MyAccount! @requiresSignIn
    " Replace the caller's recovery codes. The codes are returned this once. Fails with REAUTH_REQUIRED when the caller did not sign in just now "
    createRecoveryCodes: CreateRecoveryCodesPayload! @requiresSignIn
    " Sign the caller out of one browser "
    endSession(id: ID!): MyAccount! @requiresSignIn
    " Sign the caller out of every browser but this one "
    endOtherSessions: MyAccount! @requiresSignIn
    " Create a token that lets a program use this API as the caller, with what the caller can do at the time or less. The token is returned this once. Fails with REAUTH_REQUIRED when the caller did not sign in just now "
    createAccessToken(input: CreateAccessTokenInput!): CreateAccessTokenPayload!
      @requiresSignIn
      @requiresAuth
    " Revoke one of the caller's access tokens. It stops working at once "
    revokeAccessToken(id: ID!): MyAccount! @requiresSignIn
    " Disconnect an app, such as an AI assistant, from the caller's account. It stops working at once "
    disconnectApp(id: ID!): MyAccount! @requiresSignIn
  }

  " The account of whoever is signed in "
  type MyAccount {
    " Not the user id that other types use "
    id: ID!
    " The main address, verified; null when it is not known here "
    email: String
    name: String
    " The ways the caller can sign in, oldest first "
    signInMethods: [SignInMethod!]!
    " From when on everybody signs in with two steps: a passkey, or a login and the code of an app; null when that is up to each person "
    secondStepRequiredFrom: DateTime
    " The app whose codes the caller signs in with after Google or an emailed link; null when that takes no second step "
    authenticatorApp: AuthenticatorApp
    " How many recovery codes were not used yet. Each stands in for the second step once "
    recoveryCodesLeft: Int!
    " The browsers the caller is signed in on, last used first "
    sessions: [AccountSession!]!
    " The last times someone signed in to the account, newest first "
    recentSignIns: [AccountSignIn!]!
    " Tokens the caller made for programs that were not revoked, newest first "
    accessTokens: [AccessToken!]!
    " Apps the caller let act for them, such as AI assistants, newest first "
    connectedApps: [ConnectedApp!]!
  }

  " How someone signs in "
  enum SignInMethodKind {
    " A Google account "
    GOOGLE
    " A link sent to an email address "
    EMAIL
    " A passkey: a fingerprint, a face or the screen lock of a device "
    PASSKEY
    " The login service Accounter used before "
    AUTH0
  }

  " A way the caller can sign in "
  type SignInMethod {
    " pass it to removeSignInMethod, and for a passkey to renamePasskey "
    id: ID!
    kind: SignInMethodKind!
    " The email address of the login, or the name of the passkey "
    label: String!
    addedAt: DateTime!
    lastUsedAt: DateTime
  }

  " What someone shows after Google or an emailed link, when their account asks for a second step "
  enum SecondStepKind {
    " A code from their authenticator app "
    AUTHENTICATOR_APP
    " One of the codes they kept for when the app is lost "
    RECOVERY_CODE
  }

  " An app on a phone or computer that makes a new code every 30 seconds, such as Google Authenticator "
  type AuthenticatorApp {
    addedAt: DateTime!
    lastUsedAt: DateTime
  }

  " Result of createRecoveryCodes "
  type CreateRecoveryCodesPayload {
    " The codes themselves. They cannot be shown again "
    codes: [String!]!
    account: MyAccount!
  }

  " A browser the caller is signed in on "
  type AccountSession {
    " pass it to endSession "
    id: ID!
    method: SignInMethodKind!
    " Such as Chrome; null when it is not known "
    browser: String
    " The operating system, such as macOS; null when it is not known "
    system: String
    ipAddress: String
    signedInAt: DateTime!
    " Refreshed at most once an hour "
    lastSeenAt: DateTime!
    " When it ends at the latest. A week without use ends it earlier "
    expiresAt: DateTime!
    " Whether this request came from it "
    isCurrent: Boolean!
  }

  " A time someone signed in to the account "
  type AccountSignIn {
    id: ID!
    method: SignInMethodKind!
    " What was shown after that; null when nothing was asked for "
    secondStep: SecondStepKind
    " Such as Chrome; null when it is not known "
    browser: String
    " The operating system, such as macOS; null when it is not known "
    system: String
    ipAddress: String
    signedInAt: DateTime!
  }

  " What a program may do with a token "
  enum AccessTokenAccess {
    " Read, and change nothing "
    READ
    " Everything its owner can do, apart from managing their account and who has access to a business "
    READ_WRITE
  }

  " A token a program uses this API with, as the person who made it "
  type AccessToken {
    " pass it to revokeAccessToken "
    id: ID!
    name: String!
    " The last characters of the token, to tell tokens apart "
    hint: String!
    access: AccessTokenAccess!
    " The businesses it can reach; null for every business of its owner, also ones they join later "
    businessIds: [ID!]
    createdAt: DateTime!
    " When it stops working, or stopped "
    expiresAt: DateTime!
    " Refreshed at most once an hour; null when it was never used "
    lastUsedAt: DateTime
  }

  " What to make an access token with "
  input CreateAccessTokenInput {
    " What it is for, to recognise it by "
    name: String!
    access: AccessTokenAccess = READ
    " The businesses it can reach; leave out for every business of the caller, also ones they join later "
    businessIds: [ID!]
    " In how many days it stops working, 1 to 365 "
    expiresInDays: Int = 90
  }

  " Result of createAccessToken "
  type CreateAccessTokenPayload {
    " The token itself. It cannot be shown again "
    token: String!
    account: MyAccount!
  }

  " An app the caller let act for them, such as an AI assistant "
  type ConnectedApp {
    " pass it to disconnectApp "
    id: ID!
    " The name the app gave itself, which nobody checked; null when it gave none "
    name: String
    " Where the app took the caller after they allowed it: a website, such as claude.ai, or the address of an app, such as cursor://anysphere.cursor-mcp/oauth/callback. Null when that is a program on their own computer "
    address: String
    " What the caller allowed it to do "
    access: AccessTokenAccess!
    connectedAt: DateTime!
    lastUsedAt: DateTime
    " When it has to ask the caller again "
    expiresAt: DateTime!
  }
`;
