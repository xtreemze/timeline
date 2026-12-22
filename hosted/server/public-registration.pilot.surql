-- Synthetic pilot only. Never apply to a private case database or expose /signup publicly.
DEFINE TABLE public_account SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD email ON public_account TYPE string;
DEFINE FIELD password_hash ON public_account TYPE string;
DEFINE FIELD verified ON public_account TYPE bool DEFAULT false;
DEFINE FIELD enabled ON public_account TYPE bool DEFAULT true;
DEFINE INDEX unique_email ON public_account FIELDS email UNIQUE;
DEFINE ACCESS public_registration ON DATABASE TYPE RECORD
  SIGNUP (
    CREATE public_account SET
      email = string::lowercase(string::trim($email)),
      password_hash = crypto::argon2::generate($password),
      verified = false,
      enabled = true
  )
  SIGNIN (
    SELECT * FROM public_account
    WHERE email = string::lowercase(string::trim($email))
      AND verified AND enabled AND crypto::argon2::compare(password_hash, $password)
  )
  DURATION FOR TOKEN 10m, FOR SESSION 10m;
