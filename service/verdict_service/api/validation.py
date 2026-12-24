from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

MAX_REPORTED_ERRORS = 10
MAX_LOCATION_LENGTH = 64


def _location(part: str | int) -> str | int:
    return part[:MAX_LOCATION_LENGTH] if isinstance(part, str) else part


async def _refuse(_request: Request, error: RequestValidationError) -> JSONResponse:
    # the default answer repeats every rejected value, so a bad batch comes back larger than it
    # went in, carrying the hashes somebody just tried to send
    errors = [
        {
            "loc": [_location(part) for part in entry["loc"]],
            "msg": entry["msg"],
            "type": entry["type"],
        }
        for entry in error.errors()[:MAX_REPORTED_ERRORS]
    ]
    return JSONResponse({"detail": errors}, status_code=422)


def install_validation_handler(app: FastAPI) -> None:
    app.add_exception_handler(RequestValidationError, _refuse)
