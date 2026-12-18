# Metro Hospital Website — Frontend

Static website for Metro Hospital (मेट्रो हॉस्पिटल), Trombay, Mumbai. Built with semantic HTML5, CSS3 and vanilla JavaScript; there is no build step.

## Structure

```
index.html            # the single page
css/styles.css        # all styles (colour palette is the --brand variables at the top)
js/main.js            # navigation, modals, appointment form validation and submission
assets/images/        # logo, favicon and doctor portrait placeholders
```

## Run locally

Any static file server works. In PowerShell, from this folder:

```powershell
npx serve . -l 3000
```

Then open `http://localhost:3000`.

## Appointment form and the backend API

The form sends `POST /api/appointments` to the Express backend, which lives in a separate project.

- Opened on `localhost` (any port other than 5000), the page calls the API at `http://localhost:5000`.
- Deployed on a real domain, it calls the API on the same domain.
- If the API is hosted elsewhere, set its address before `js/api-config.js` loads on both the homepage and the staff portal:

```html
<script>window.METRO_API_BASE = 'https://api.example.com';</script>
<script src="js/main.js" defer></script>
```

Without a reachable backend the page still works, but submitting the form shows an error asking the visitor to call the hospital.

## Editing hospital details

Search `index.html` for `EDIT:` comments (doctor cards, visiting hours, legal text). The phone number appears in `index.html` and `js/main.js`.
