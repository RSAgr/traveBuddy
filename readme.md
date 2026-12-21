# TraveBuddy

[**Open the live demo**](https://travebuddy-34rq.onrender.com/) · [**Watch the 2:08 voice and planner demo**](https://travebuddy-34rq.onrender.com/travebuddy-demo.mp4) · [Check API health](https://travebuddy-api.onrender.com/health)

TraveBuddy compares travel options, checks your budget, and builds an itinerary. The public demo uses sample inventory and simulated bookings. It does not buy tickets, charge money, or write to a blockchain.

[![Watch the TraveBuddy demo with Gemini Live, microphone shutdown, spoken results and a budget revision](docs/travebuddy-preview.jpg)](https://travebuddy-34rq.onrender.com/travebuddy-demo.mp4)

| Video | What to watch for |
| --- | --- |
| [0:00](https://travebuddy-34rq.onrender.com/travebuddy-demo.mp4#t=0) | A traveller gives the route, dates and budget. Gemini Live reads the details back. |
| [0:44](https://travebuddy-34rq.onrender.com/travebuddy-demo.mp4#t=44) | “Plan my trip” submits the search. The mic turns off and the dashboard opens. |
| [0:52](https://travebuddy-34rq.onrender.com/travebuddy-demo.mp4#t=52) | Gemini reads the simulated total aloud with the mic off. |
| [1:15](https://travebuddy-34rq.onrender.com/travebuddy-demo.mp4#t=75) | Use the form, revise a budget in chat and compare train and flight options. |

The voice chapter uses a synthetic traveller, recorded Gemini Live replies and screens from a local test of the app. Pauses are shortened. [Download the MP4 from GitHub](https://github.com/RSAgr/traveBuddy/raw/refs/heads/main/frontend/public/travebuddy-demo.mp4).

## Try voice planning

When the server has voice enabled, choose **Start hands-free with Gemini Live** and allow microphone access. Google receives the audio and trip details. Use sample data.

> Ranchi to Puri tomorrow for two days, one adult, a budget of twenty-five thousand rupees, flights only.

Check the draft and say **“plan my trip”** to submit. The call closes automatically. Keep the tab open to hear the result, or use **Mute result** or **Play result**. Say **“stop”** during a conversation to end it without submitting. If the quote exceeds your budget, choose **Resume voice** or type a new budget in chat.

If the voice button is unavailable, use the form and chat or follow the [Gemini Live setup guide](VOICE.md).

## Try the demo

1. Select **Ranchi, Jharkhand, India** as the origin and **Puri, Odisha, India** as the destination.
2. Choose a future departure date and an end date two days later. Keep one adult and no children.
3. Enter **25000** as the total budget in rupees, select **Book early**, and enter `Flight only` in the preferences field. Click **Plan My Trip**.
4. Review the selected flight and hotel, the total, and the booking timeline. The other transport and hotel cards show alternatives.

To reproduce the train example in the video, select **Re-plan**, leave preferences blank, and enter **500** as the budget. When the planner asks for a higher budget, reply with `budget 25000`. The sample prices can change between checks.

The first request can take a little longer while the server starts. If a saved trip expires after a server restart, select **Re-plan** to start again.

## How the planner works

The React form sends dates, party size, budget, and preferences to FastAPI. A LangGraph workflow searches the catalog, compares travel and accommodation options, and checks whether the selected combination fits the budget. The chat accepts simple updates such as a revised budget.

The public deployment uses the local parser and decision rules. The repository also includes optional Gemini, PostgreSQL, Algorand, and x402 integrations. These require separate configuration.

## Key features

### Price monitoring

The scheduler records price snapshots for the route and uses a price model to estimate the next price. The decision engine can wait, ask for clarification, or simulate a booking. It checks the proposed cost and transport preferences before proceeding. **Postpone as long as possible** can leave the planner monitoring prices, so use **Book early** for a short walkthrough.

### x402 Algorand Micropayments for Price Data

The mock price catalog is exposed as a separately runnable paid API, so the
travel agent can demonstrate the same pay-per-request behavior it would use
with a real provider. When enabled, `GET /api/prices` returns an HTTP `402`
with x402 payment requirements; the agent's x402 AVM client signs a USDC
Algorand TestNet payment, retries the request, and receives the quote only
after the facilitator verifies and settles it.

For a local demo, create and fund two Algorand TestNet accounts, opt both into
TestNet USDC (ASA `10458941`), then copy the x402 values from
`backend/x402.env.example` to your uncommitted `.env`. Start the two processes
from `backend`:

```bash
uvicorn main:price_api --port 4021
uvicorn main:app --reload --port 8000
```

`PRICE_API_URL=http://127.0.0.1:4021` makes the agent use the paid service.
Keep it unset for the existing zero-cost local mock mode. The price service
uses `https://facilitator.goplausible.xyz` by default; change
`X402_FACILITATOR_URL` if your event provides another Algorand-capable
facilitator.

To create the two wallets in code, run
`python scripts/bootstrap_x402_testnet.py`. It prints the environment values
and wallet addresses. After claiming TestNet ALGO and USDC from their faucets,
add both mnemonics to `.env` and run the same command again; it submits the
USDC opt-in transactions automatically.

### Complete Itinerary Planning

TraveBuddy now plans beyond a single ticket:
- Evaluates transport, hotels, restaurants, and key public-place booking options
- Builds a timeline with boarding, departure, arrival, hotel check-in/check-out, meals, and destination activities
- Shows the selected booking combo separately from candidate options
- Uses a hand-curated Ranchi to Puri catalog for local demos, and generates a believable catalog for any other city pair

## Technology Stack

### Backend
- **Runtime**: Python with FastAPI
- **AI & Parsing**: Google Generative AI fallback plus deterministic local parsing in mock mode
- **Orchestration**: LangGraph for stateful trip planning, clarification loops, tool routing, ML prediction, and decision validation
- **ML Pipeline**: scikit-learn price prediction service with offline synthetic-data training support
- **Blockchain**: Algorand (py-algorand-sdk, PyTeal for smart contracts)
- **Async Processing**: asyncio for non-blocking job scheduling
- **Smart Contract Language**: PyTeal for contract logic

### Frontend
- **Framework**: React 19 + JavaScript (Vite), React Router
- **Styling**: Tailwind CSS
- **State Management**: React Context API
- **API Integration**: RESTful endpoints to backend

## Architecture Overview

### Backend Services

The backend follows a service-oriented architecture with clear separation of concerns:

- **ai_parser.py**: Parses user travel requirements into structured constraints using LLM
- **langgraph_orchestrator.py**: Maintains conversation state, asks clarifying questions, chooses search tools, and coordinates ML/decision/booking flow
- **search_tools.py**: Exposes transport and hotel search tools to the orchestration layer
- **scheduler.py**: Async monitoring loop that triggers booking decisions at optimal times
- **decision_engine.py**: LLM decision agent plus deterministic policy validation for BOOK/WAIT decisions
- **ml_service.py**: ML abstraction for price prediction, trend, and confidence signals
- **price_snapshots.py**: Converts current component prices into ML-ready snapshot records
- **api_fetcher.py**: Fetches mock/synthetic price components while keeping a provider-normalized interface
- **mock_travel_data.py**: Local Ranchi to Puri catalog for flights, trains, buses, hotels, restaurants, and public-place activities
- **itinerary_builder.py**: Builds a complete selected itinerary and user-facing timeline
- **booking_executor.py**: Logs simulated bookings
- **contract_service.py**: Provides optional Algorand application deployment and calls
- **algorand_client.py**: Client for Algorand blockchain interaction

Entry point: `backend/main.py` with route orchestration through `backend/routes/trip.py`.

### Optional Algorand integration

The backend includes PyTeal contract code and helpers to deploy an Algorand application and submit an approval call. The hosted planner uses a mock contract. Its confirmation is a simulation, and the booking executor logs the selected components. End-to-end escrow, provider settlement, and refunds are outside the demo.

## Getting Started

### Prerequisites

- Python 3.12 and Node.js 22 are the versions used in CI.
- Algorand node access for real contract deployment, or mock mode for local demos
- Optional API keys for LLM/maps integrations

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/RSAgr/traveBuddy.git
   cd traveBuddy
   ```

2. Set up the Python backend:
   ```bash
   cd backend
   python -m venv venv
   source venv/bin/activate  # On Windows: venv\Scripts\activate
   pip install -r requirements-core.txt
   ```

3. Configure environment variables:
   The demo works with the defaults. For optional integrations, install `requirements.txt` and configure the relevant values in an uncommitted `backend/.env` file.
   ```
   ALGOD_ADDRESS=<your-algorand-node-address>
   ALGOD_TOKEN=<your-algorand-node-token>
   USER_MNEMONIC=<your-algorand-account-mnemonic>
   GEMINI_API_KEY=<your-google-generative-ai-key>
   MOCK_TRAVEL_DATA_ENABLED=true
   ```

   For easiest local development, set:
   ```
   MOCK_TRAVEL_DATA_ENABLED=true
   MOCK_CONTRACT_ENABLED=true
   ```

   Mock mode avoids external travel APIs and blockchain writes. The local development price pipeline uses rich mock data for Ranchi to Puri, including flights, trains, buses, hotels, restaurants, and activities. Synthetic generation remains available as a fallback for other destinations.

   Add your Google Maps key to `backend/.env` or the root `.env` (it is used by the backend's
   `/places/autocomplete` endpoint and never sent to the browser):
   ```
   GOOGLE_MAPS_API_KEY=<your-google-maps-api-key>
   ```

4. Set up the React frontend:
   ```bash
   cd ../frontend
   npm install
   ```

5. Optional: train the offline price model from synthetic data:
   ```bash
   cd ../backend
   python generate_synthetic_price_data.py
   python train_price_model.py
   ```

### Running Locally

No database, API keys or blockchain node are required for the local demo. With
`MOCK_TRAVEL_DATA_ENABLED=true` (the default) the backend uses the built-in
travel catalog, and if PostgreSQL is not configured or not running it falls
back to in-memory storage automatically (set `DATABASE_REQUIRED=true` to make
PostgreSQL mandatory). `GET /health` reports which mode is active.

1. Start the backend server:
   ```bash
   cd backend
   uvicorn main:app --reload
   ```
   The API will be available at `http://localhost:8000`.

2. Start the frontend development server:
   ```bash
   cd frontend
   npm run dev
   ```
   The application will be available at `http://localhost:3000`.

### Deploying

See [DEPLOY.md](DEPLOY.md) for a one-server AWS Lightsail deployment with Docker Compose and automatic HTTPS.

## Checking a trip

Use the **Trip ID** button to copy the identifier for a plan. The API exposes the current status, price history, and latest decision at `GET /status/{trip_id}`. In-memory sessions can expire if the service restarts.

## Local Demo Scenario

The most complete mock dataset currently targets:
- **Origin**: Ranchi, Jharkhand, India
- **Destination**: Puri, Odisha, India
- **Transport**: flights to Bhubaneswar with Puri transfer, direct trains, and buses
- **Stay**: multiple Puri hotels with check-in/check-out and amenities
- **Itinerary**: restaurants, beach/cultural activities, and public-place booking options

Try planning a trip from Ranchi to Puri with a budget and travel dates. The UI will show candidate options, the selected combo, total cost, and a timeline for the complete itinerary.

## Why Algorand?

Algorand was chosen for TraveBuddy because of:

- **Pure Proof of Stake**: Energy-efficient without proof-of-work wastage
- **Deterministic Finality**: Transactions are final instantly—no forks or rollbacks
- **High Throughput**: Capable of processing thousands of transactions per second
- **Low Latency**: Block times of ~4 seconds enable responsive booking execution
- **Affordable**: Minimal transaction fees make frequent price checks economical
- **Scalability**: Can handle volume growth without congestion
- **PyTeal Support**: Native smart contract framework enabling complex booking logic

## Project Status

Run `python -m pip install -r requirements-test.txt` and `python -m pytest -q` from `backend`. Run `npm run lint` and `npm run build` from `frontend`.

## Code Style & Architecture Guidelines

- Keep backend services small and single-purpose (see existing services pattern)
- Prefer functional service code over classes unless stateful behavior is required
- Place API-layer validation in route handlers; business logic in services
- Use Pydantic models from `backend/models/schema.py` for typed structures
- Maintain async style for long-running workflows using asyncio
- Treat contract deployment as environment-dependent

## Contributing

Contributions are welcome. Please ensure:
- Code follows the existing service-oriented architecture
- Smart contract changes are thoroughly tested
- Environment variables are never committed; use `.env` files
- Async patterns remain non-blocking and resilient

## License

This project is open source under the MIT License. See the LICENSE file for details.

## Contact

For questions or feedback about TraveBuddy, please open an issue on GitHub.

## PostgreSQL persistence

The database stores only durable records: trip/project metadata, historical price observations, booking decisions, and public blockchain deployment metadata. Live LangGraph state, API responses, and caches remain in memory.

For local development, start PostgreSQL with `docker compose up -d postgres`, then from `backend/` run `python scripts/migrate.py`. Copy `.env.example` to `.env` and set `DATABASE_URL`. To load the existing training history, run `python scripts/import_price_history.py data/synthetic_price_history.csv`; train from it with `python train_price_model.py --database`.

## Smart auto-booking / price-rise protection

Pass an `auto_booking` object to `POST /create_trip` (or `POST /trip/{trip_id}/message`) to enable deterministic price protection. For example: `{"enabled": true, "price_rise_threshold_percent": 10, "max_wait_hours": 24, "minimum_confidence": 0.5, "tracked_component_types": ["transport", "stay", "activity"]}`. The system books only when the ML predicted rise meets the threshold and confidence, or when the wait/deadline expires; hard budget and transport constraints are still enforced. The policy and trigger are persisted with the decision.
