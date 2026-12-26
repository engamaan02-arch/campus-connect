import os
from uuid import UUID

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client

load_dotenv()

app = Flask(__name__)


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-User-Id"
    return response


@app.route("/<path:path>", methods=["OPTIONS"])
@app.route("/", methods=["OPTIONS"])
def cors_preflight(path=""):
    return "", 204

supabase_url = os.environ.get("SUPABASE_URL")
supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
supabase: Client | None = (
    create_client(supabase_url, supabase_key) if supabase_url and supabase_key else None
)


def database():
    if supabase is None:
        return None, (jsonify(error="Supabase is not configured"), 503)
    return supabase, None


def db_error(error: Exception):
    message = getattr(error, "message", str(error))
    return jsonify(error=message), 400


def valid_uuid(value: str) -> bool:
    try:
        UUID(value)
        return True
    except (ValueError, TypeError, AttributeError):
        return False


@app.get("/api/events")
def list_events():
    client, failure = database()
    if failure:
        return failure

    query = client.table("events").select("*")
    status = request.args.get("status")
    if status:
        query = query.eq("status", status)
    try:
        response = query.execute()
        counts_response = client.table("registrations").select("event_id").execute()
        counts = {}
        for registration in counts_response.data or []:
            event_id = registration.get("event_id")
            counts[event_id] = counts.get(event_id, 0) + 1
        events = [{**event, "registration_count": counts.get(event.get("id"), 0)} for event in (response.data or [])]
        return jsonify(events), 200
    except APIError as error:
        return db_error(error)


@app.get("/api/users")
def list_users():
    client, failure = database()
    if failure:
        return failure
    try:
        response = client.table("users").select("id, email, role").order("email").execute()
        return jsonify(response.data), 200
    except APIError as error:
        return db_error(error)


@app.post("/api/events")
def create_event():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="Request body must be a JSON object"), 400
    title = str(payload.get("title", "")).strip()
    organizer_id = payload.get("organizer_id")
    try:
        capacity = int(payload.get("capacity", 0))
    except (TypeError, ValueError):
        return jsonify(error="capacity must be a number"), 400
    status = str(payload.get("status", "open")).lower()
    if not title:
        return jsonify(error="title is required"), 400
    if not valid_uuid(organizer_id):
        return jsonify(error="organizer_id must be a valid UUID"), 400
    if capacity < 1:
        return jsonify(error="capacity must be at least 1"), 400
    if status not in ("open", "draft"):
        return jsonify(error="status must be open or draft"), 400
    client, failure = database()
    if failure:
        return failure
    try:
        response = client.table("events").insert({
            "title": title,
            "capacity": capacity,
            "status": status,
            "organizer_id": organizer_id,
        }).execute()
        return jsonify(response.data[0]), 201
    except APIError as error:
        return db_error(error)


@app.get("/api/events/<event_id>")
def get_event(event_id: str):
    if not valid_uuid(event_id):
        return jsonify(error="event id must be a valid UUID"), 400

    client, failure = database()
    if failure:
        return failure
    try:
        response = client.table("events").select("*").eq("id", event_id).maybe_single().execute()
        if response.data is None:
            return jsonify(error="Event not found"), 404
        return jsonify(response.data), 200
    except APIError as error:
        return db_error(error)


@app.post("/api/registrations")
def create_registration():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="Request body must be a JSON object"), 400

    user_id = payload.get("user_id")
    event_id = payload.get("event_id")
    if not valid_uuid(user_id) or not valid_uuid(event_id):
        return jsonify(error="user_id and event_id must be valid UUIDs"), 400

    client, failure = database()
    if failure:
        return failure

    try:
        # The demo UI accepts a user UUID directly and has no sign-in/profile
        # flow. Create a minimal local profile so registrations satisfy the
        # registrations.user_id foreign key. Keep existing profile data intact.
        user_response = (
            client.table("users")
            .select("id")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )
        if not user_response.data:
            client.table("users").insert({
                "id": user_id,
                "email": f"student+{user_id}@campus-connect.local",
                "role": "student",
            }).execute()

        # Return an existing registration as 409 (unique user/event registration).
        existing = (
            client.table("registrations")
            .select("id")
            .eq("user_id", user_id)
            .eq("event_id", event_id)
            .limit(1)
            .execute()
        )
        if existing.data:
            return jsonify(error="User is already registered for this event"), 409

        event_response = (
            client.table("events")
            .select("id, capacity, status")
            .eq("id", event_id)
            .maybe_single()
            .execute()
        )
        event = event_response.data
        if event is None:
            return jsonify(error="Event not found"), 404
        if event.get("status", "").lower() not in ("open", "published", "active"):
            return jsonify(error="Event is not open for registration"), 409

        count_response = (
            client.table("registrations")
            .select("id", count="exact")
            .eq("event_id", event_id)
            .execute()
        )
        capacity = event.get("capacity")
        if capacity is not None and count_response.count is not None and count_response.count >= capacity:
            return jsonify(error="Event is at capacity"), 409

        response = (
            client.table("registrations")
            .insert({"user_id": user_id, "event_id": event_id})
            .execute()
        )
        return jsonify(response.data[0]), 201
    except APIError as error:
        # Handle a concurrent duplicate insert when a unique constraint exists.
        code = getattr(error, "code", None)
        if code == "23505":
            return jsonify(error="User is already registered for this event"), 409
        return db_error(error)


@app.get("/api/me/registrations")
def my_registrations():
    # No authentication is configured; callers supply the user_id explicitly.
    user_id = request.args.get("user_id")
    if not valid_uuid(user_id):
        return jsonify(error="Provide a valid user_id query parameter"), 400

    client, failure = database()
    if failure:
        return failure
    try:
        response = (
            client.table("registrations")
            .select("*, events(*)")
            .eq("user_id", user_id)
            .execute()
        )
        return jsonify(response.data), 200
    except APIError as error:
        return db_error(error)


@app.get("/api/events/<event_id>/registrations")
def event_registrations(event_id: str):
    if not valid_uuid(event_id):
        return jsonify(error="event id must be a valid UUID"), 400

    client, failure = database()
    if failure:
        return failure
    active_user_id = request.args.get("user_id")
    if not valid_uuid(active_user_id):
        return jsonify(error="Provide a valid user_id query parameter"), 400
    try:
        event_response = (
            client.table("events").select("id, organizer_id").eq("id", event_id).maybe_single().execute()
        )
        if event_response.data is None:
            return jsonify(error="Event not found"), 404
        if event_response.data.get("organizer_id") != active_user_id:
            return jsonify(error="Only the event organizer can view this roster"), 403
        response = (
            client.table("registrations")
            .select("*, users(id, email, role)")
            .eq("event_id", event_id)
            .execute()
        )
        return jsonify(response.data), 200
    except APIError as error:
        return db_error(error)


@app.get("/")
def index():
    return jsonify(message="Events API", endpoints=[
        "GET /api/users",
        "GET /api/events",
        "GET /api/events/<id>",
        "POST /api/events",
        "POST /api/registrations",
        "GET /api/me/registrations?user_id=<uuid>",
        "GET /api/events/<id>/registrations",
    ])


if __name__ == "__main__":
    app.run(debug=True)
