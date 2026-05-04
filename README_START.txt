Zee Cafe Attendance - Firebase Live Version

This project is already filled with your Firebase config.

Before using it for real, do these 2 things in Firebase console:

1) Firestore Database
- Go to Build > Firestore Database
- Click Create database
- Start in test mode OR paste the rules below

Suggested simple rules for current trusted cafe usage:

rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /attendance/{document=**} {
      allow read, write: if true;
    }
  }
}

2) Deploy your site again on Vercel after uploading these files to GitHub.

Notes:
- Admin password is still: 345678
- Success page waits 10 seconds before returning
- Attendance data is shared across phone and computer through Firebase
- Manual time adjustment and reports are inside the admin section

If you want stronger security later, move admin to Firebase Auth.
