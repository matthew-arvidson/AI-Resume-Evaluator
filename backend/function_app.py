import azure.functions as func
from evaluate_candidate import bp as evaluate_candidate_bp

app = func.FunctionApp(http_auth_level=func.AuthLevel.ANONYMOUS)
app.register_blueprint(evaluate_candidate_bp)
