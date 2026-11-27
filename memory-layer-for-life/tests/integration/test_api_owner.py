"""The owner console and the access list kept from a phone (ADR-078)."""

import uuid

from app.domain.principal import Principal
from tests.integration.conftest import AssistantHarnessFactory
from tests.support.app_api import API
from tests.support.assistant import new_principal

OWNER = f"{API}/owner"
OWNER_EMAIL = "r4inr3aper@gmail.com"


def owner_principal(*, email: str = OWNER_EMAIL, verified: bool = True) -> Principal:
    return Principal(
        id=uuid.uuid4(), email=email, display_name="Owner", email_verified_by_google=verified
    )


async def test_only_the_owner_gets_in(assistant_api_with: AssistantHarnessFactory) -> None:
    async with assistant_api_with() as api:
        owner = await api.client.get(f"{OWNER}/overview", headers=api.sign_in(owner_principal()))
        someone = await api.client.get(
            f"{OWNER}/overview", headers=api.sign_in(new_principal("Ada"))
        )
    assert owner.status_code == 200, owner.text
    assert someone.status_code == 403
    assert someone.json()["error_code"] == "OWNER_ONLY"


async def test_the_owners_address_typed_into_a_password_sign_up_is_not_the_owner(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with() as api:
        response = await api.client.get(
            f"{OWNER}/overview", headers=api.sign_in(owner_principal(verified=False))
        )
    assert response.status_code == 403


async def test_case_does_not_matter_for_the_owner(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with() as api:
        headers = api.sign_in(owner_principal(email="R4inR3aper@Gmail.com"))
        me = (await api.client.get(f"{API}/me", headers=headers)).json()
    assert me["is_owner"] is True


async def test_me_says_who_is_the_owner_and_the_owner_has_no_limit(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with() as api:
        owner = api.sign_in(owner_principal())
        ada = api.sign_in(new_principal("Ada"))
        assert (await api.client.get(f"{API}/me", headers=owner)).json()["is_owner"] is True
        assert (await api.client.get(f"{API}/me", headers=ada)).json()["is_owner"] is False
        usage = (await api.client.get(f"{API}/me/usage", headers=owner)).json()
    assert usage["prompt_limit"] is None


async def test_a_friend_added_from_the_phone_can_sign_in_and_removed_cannot(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with(ACCESS_ALLOWED_EMAILS=["root@example.com"]) as api:
        owner = api.sign_in(owner_principal())
        grace = api.sign_in(new_principal("Grace"))
        before = await api.client.get(f"{API}/me", headers=grace)
        assert before.status_code == 403

        added = await api.client.post(
            f"{OWNER}/access", headers=owner, json={"email": "  Grace@Example.com "}
        )
        assert added.status_code == 201, added.text
        view = added.json()
        assert view["invite_only"] is True
        assert [entry["email"] for entry in view["entries"]] == [
            OWNER_EMAIL,
            "root@example.com",
            "grace@example.com",
        ]
        assert (await api.client.get(f"{API}/me", headers=grace)).status_code == 200

        removed = await api.client.delete(f"{OWNER}/access/grace@example.com", headers=owner)
        assert removed.status_code == 200
        assert (await api.client.get(f"{API}/me", headers=grace)).status_code == 403


async def test_a_list_kept_from_the_phone_closes_an_open_app(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with() as api:
        owner = api.sign_in(owner_principal())
        ada = api.sign_in(new_principal("Ada"))
        assert (await api.client.get(f"{API}/me", headers=ada)).status_code == 200
        view = (await api.client.get(f"{OWNER}/access", headers=owner)).json()
        assert view["invite_only"] is False

        await api.client.post(f"{OWNER}/access", headers=owner, json={"email": "x@example.com"})

        api.container.user_service._current.clear()
        assert (await api.client.get(f"{API}/me", headers=ada)).status_code == 403
        assert (await api.client.get(f"{API}/me", headers=owner)).status_code == 200


async def test_an_owner_or_a_server_setting_cannot_be_removed_from_the_phone(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with(ACCESS_ALLOWED_EMAILS=["root@example.com"]) as api:
        owner = api.sign_in(owner_principal())
        first = await api.client.delete(f"{OWNER}/access/{OWNER_EMAIL}", headers=owner)
        second = await api.client.delete(f"{OWNER}/access/root@example.com", headers=owner)
        bad = await api.client.post(f"{OWNER}/access", headers=owner, json={"email": "nope"})
    assert first.status_code == 422
    assert second.status_code == 422
    assert bad.status_code == 422


async def test_a_limit_set_from_the_phone_applies(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with() as api:
        owner = api.sign_in(owner_principal())
        ada_principal = new_principal("Ada")
        ada = api.sign_in(ada_principal)
        await api.client.get(f"{API}/me", headers=ada)

        people = (await api.client.get(f"{OWNER}/people", headers=owner)).json()["items"]
        row = next(item for item in people if item["id"] == str(ada_principal.id))
        assert row["messages_today"] == 0
        assert "text" not in row

        response = await api.client.patch(
            f"{OWNER}/people/{ada_principal.id}", headers=owner, json={"daily_limit": 100}
        )
        assert response.status_code == 204
        usage = (await api.client.get(f"{API}/me/usage", headers=ada)).json()
    assert usage["prompt_limit"] == 100


async def test_the_owner_sees_how_the_app_is_used(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    async with assistant_api_with() as api:
        headers = api.sign_in(owner_principal())
        empty = await api.client.get(f"{OWNER}/analytics", headers=headers)
        now = api.clock().isoformat()
        batch = {
            "context": {
                "install_id": "install-0001",
                "app_version": "1.0.0",
                "platform": "android",
                "os_version": "35",
                "device": "Pixel 9",
                "locale": "en-IN",
                "timezone": "Asia/Kolkata",
                "network": "wifi",
            },
            "events": [
                {
                    "id": str(uuid.uuid4()),
                    "name": name,
                    "screen": "chat",
                    "props": {},
                    "at": now,
                    "session_id": "session-01",
                }
                for name in ("app_open", "screen_view", "message_sent")
            ],
        }
        sent = await api.client.post(f"{API}/analytics/events", json=batch, headers=headers)
        filled = await api.client.get(f"{OWNER}/analytics?days=7", headers=headers)
        details = await api.client.get(f"{OWNER}/analytics/details?days=7", headers=headers)
        someone = await api.client.get(
            f"{OWNER}/analytics", headers=api.sign_in(new_principal("Ada"))
        )

    assert empty.status_code == 200, empty.text
    assert sent.status_code == 202, sent.text
    assert filled.status_code == 200, filled.text
    body = filled.json()
    assert body["overview"]["dau"] == 1
    assert body["overview"]["series"][-1]["messages"] == 1
    assert body["overview"]["series"][-1]["new_people"] == 1
    assert details.status_code == 200, details.text
    assert {"features", "funnels", "replies", "errors", "insights"} <= details.json().keys()
    assert "message" not in str(details.json()["errors"])
    assert someone.status_code == 403
