"""
CAVA — Scene Classification using ResNet18 + Places365
Classifies the overall environment/scene context from a video frame.

Places365 pretrained weights are downloaded automatically on first run
and cached in the backend/models/ directory.

Reference: http://places2.csail.mit.edu/
"""

import os
import torch
import torch.nn as nn
import torchvision.models as models
import torchvision.transforms as transforms
import numpy as np
import cv2
from pathlib import Path

from .scene_mapper import map_scene_top5

# Path to cache the downloaded weights
MODELS_DIR = Path(__file__).resolve().parent.parent / "models"
WEIGHTS_URL = "http://places2.csail.mit.edu/models_places365/resnet18_places365.pth.tar"
WEIGHTS_PATH = MODELS_DIR / "resnet18_places365.pth.tar"
LABELS_URL = "https://raw.githubusercontent.com/csailvision/places365/master/categories_places365.txt"
LABELS_PATH = MODELS_DIR / "categories_places365.txt"


def _download_file(url: str, dest: Path):
    """Download a file with progress indication."""
    import urllib.request
    print(f"[SceneModel] Downloading {dest.name} from {url} ...")
    dest.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(url, dest)
    print(f"[SceneModel] Downloaded to {dest}")


class SceneModel:
    def __init__(self, device: str = "cpu"):
        """
        Load ResNet18 with Places365 pretrained weights.
        Downloads weights (~45MB) and class labels on first run.

        Args:
            device: "cpu" or "cuda" if GPU available
        """
        self.device = torch.device(device)
        MODELS_DIR.mkdir(parents=True, exist_ok=True)

        # Download weights if not cached
        if not WEIGHTS_PATH.exists():
            _download_file(WEIGHTS_URL, WEIGHTS_PATH)

        # Download class labels if not cached
        if not LABELS_PATH.exists():
            _download_file(LABELS_URL, LABELS_PATH)

        # Load class names
        with open(LABELS_PATH) as f:
            # Each line: "/a/abbey 0" → keep just the name
            self.classes = [line.strip().split(" ")[0][3:] for line in f]

        # Build ResNet18 with 365 output classes
        self.model = models.resnet18(weights=None)
        self.model.fc = nn.Linear(self.model.fc.in_features, 365)

        # Load Places365 weights
        checkpoint = torch.load(WEIGHTS_PATH, map_location=self.device)
        state_dict = {
            k.replace("module.", ""): v
            for k, v in checkpoint["state_dict"].items()
        }
        self.model.load_state_dict(state_dict)
        self.model.eval()
        self.model.to(self.device)

        # Image preprocessing (ImageNet normalization)
        self.transform = transforms.Compose([
            transforms.ToPILImage(),
            transforms.Resize((256, 256)),
            transforms.CenterCrop(224),
            transforms.ToTensor(),
            transforms.Normalize(
                mean=[0.485, 0.456, 0.406],
                std=[0.229, 0.224, 0.225]
            ),
        ])

        print(f"[SceneModel] Ready. {len(self.classes)} scene classes loaded.")

    def classify(self, frame: np.ndarray) -> dict:
        """
        Classify the scene context of a BGR video frame.

        Args:
            frame: BGR image (from cv2)

        Returns:
            {
                "raw_label":    "office",
                "mapped_label": "workspace",
                "confidence":   0.87,
                "top5":         [("office", 0.87), ("computer_room", 0.05), ...]
            }
        """
        # Convert BGR → RGB for PyTorch
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        tensor = self.transform(rgb).unsqueeze(0).to(self.device)

        with torch.no_grad():
            logits = self.model(tensor)
            probs = torch.softmax(logits, dim=1)[0]

        top5_idx = probs.topk(5).indices.tolist()
        top5 = [(self.classes[i], round(probs[i].item(), 4)) for i in top5_idx]

        raw_label  = top5[0][0]
        # Bug fix: scan top-5 for first mappable label instead of only checking top-1.
        # Previously anything where the correct category was ranked 2nd–5th was
        # silently mis-labelled as "other" with low confidence.
        mapped_label, confidence = map_scene_top5(top5)

        return {
            "raw_label":    raw_label,
            "mapped_label": mapped_label,
            "confidence":   confidence,
            "top5":         top5,
        }


# ---------- Quick test ----------
if __name__ == "__main__":
    import sys
    model = SceneModel()

    # Test on webcam frame
    cap = cv2.VideoCapture(0)
    ret, frame = cap.read()
    cap.release()

    if ret:
        result = model.classify(frame)
        print(f"\nScene: {result['raw_label']} → {result['mapped_label']} ({result['confidence']:.1%})")
        print("Top 5:")
        for label, prob in result["top5"]:
            print(f"  {label:30s} {prob:.1%}")
    else:
        print("[ERROR] Could not capture frame from webcam.")
