FROM public.ecr.aws/lambda/python:3.12

# Install dependencies (build context is the monorepo root)
COPY backend/requirements.txt ${LAMBDA_TASK_ROOT}/
RUN pip install --no-cache-dir -r ${LAMBDA_TASK_ROOT}/requirements.txt

# Copy backend code, solver package, and demo wedding dataset
COPY backend/ ${LAMBDA_TASK_ROOT}/
COPY solver/ ${LAMBDA_TASK_ROOT}/solver/
COPY data/demo_wedding.json ${LAMBDA_TASK_ROOT}/data/demo_wedding.json

# Set Lambda handler entrypoint
CMD ["handler.lambda_handler"]
